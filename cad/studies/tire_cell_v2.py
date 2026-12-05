"""
OTTO-TIRE v2 concept study (docs/OTTO-TIRE-V2-DESIGN.md): 2 six-axis arms on in-floor tracks and a wheel wall each side.

It answers, before any CAD is built: where each arm's track must lie so that one arm reaches both wheels of every fleet
car on the lift, the same wheels with the car lowered (the final torque), and every cell of its wheel wall; and what the
wrist carries. It writes the numbers to stdout and a plan and an elevation, to scale, as SVG.

    python3 cad/studies/tire_cell_v2.py            # prints the tables, writes docs/otto-tire-v2/*.svg

Frame: the bay's (tireSpec.ts). Origin at the lift mark on the floor, +X west, +Y up, +Z north. Metres.
Every arm dimension is a CLASS dimension of a 210 kg, 2.65 m industrial arm (ASSUMPTION until the chosen maker's drawing).
"""
import math
import os

# ── the bay (tireBayFit.ts TIRE_BAY, read 2026-12-03) ─────────────────────────────────────────────────────────────
BAY = dict(half_width=4.211, north=6.890, south=6.890, door_half=2.632, roof=5.790)

# ── the fleet (src/lib/fleetModels/specs, read 2026-12-03): length, front axle from the bumper, wheelbase, width, track,
#    tyre radius, tyre width ────────────────────────────────────────────────────────────────────────────────────────
FLEET = {
    'tesla_model_y':      dict(L=4.790, FA=0.870, WB=2.890, W=1.920, track=1.64, R=0.356, w=0.255),
    'waymo_ipace':        dict(L=4.682, FA=0.845, WB=2.990, W=1.895, track=1.64, R=0.376, w=0.245),
    'waymo_ojai':         dict(L=4.688, FA=0.800, WB=3.008, W=1.995, track=1.70, R=0.365, w=0.245),
    'lucid_gravity_nuro': dict(L=5.030, FA=0.900, WB=3.040, W=2.000, track=1.70, R=0.385, w=0.265),
    'tesla_cybercab':     dict(L=4.445, FA=0.790, WB=2.840, W=1.753, track=1.50, R=0.385, w=0.235),
    'zoox_robotaxi':      dict(L=3.630, FA=0.420, WB=2.790, W=1.830, track=1.60, R=0.370, w=0.225),
}
SERVICE_RISE, DROOP = 0.50, 0.06          # tireSpec.LIFT.serviceRise, tireProgram.WHEEL_DROOP

# ── the arm: class dimensions of a 210 kg / 2.65 m six-axis arm (ASSUMPTION) ──────────────────────────────────────
ARM = dict(
    a1=0.312,        # J1 axis to J2 axis, horizontal
    d1=0.670,        # base plate to J2 axis
    a2=1.075,        # upper arm, J2 to J3
    a3=0.225,        # J3 to the forearm's axis
    d4=1.280,        # J3 to the wrist centre, along the forearm
    d6=0.215,        # wrist centre to the flange
    rear=0.80,       # J1's rear interference radius (motors, balancer)
    base_half=0.45,  # the base's half-width
    payload=210.0, j5_nm=1360.0, j6_nm=735.0,
)
FOREARM = math.hypot(ARM['a3'], ARM['d4'])
REACH_MAX = ARM['a2'] + FOREARM            # J2 to the wrist centre, arm straight
# The study keeps the wrist centre between 0.80 m and 90 % of the straight arm from J2 (off both singular ends), and at
# least 0.60 m from J1's axis in plan (off the overhead singularity and the arm's own base).
REACH_LO, REACH_HI, RADIAL_LO = 0.90, 0.90 * REACH_MAX, 0.70

# ── the track: in the floor, its carriage deck this far above the floor ───────────────────────────────────────────
DECK = 0.12
J2_Y = DECK + ARM['d1']

# ── the head (the v1 head, kept: tireSpec.HEAD), carried on the arm's flange through a force sensor ───────────────
# The head HANGS under the arm's flange, as v1's hangs under its tilt axis (tireSpec.HEAD.tiltX, tiltY): the flange's axis is
# vertical, 0.40 m behind the held wheel's outer face, and the flange is 0.405 m above the spindles' axis. The arm's J6
# turns the head about the vertical (the wheel's toe and steer angle); J4 and J5 set its camber.
HEAD = dict(
    back=0.40,       # the flange's axis behind the held wheel's outer face
    up=0.405,        # the flange above the spindles' axis (force sensor and adapter 0.085 + v1's 0.32)
    length=0.78,     # the housing's length behind the wheel's face (v1: 0.60 behind the mast + 0.18 ahead)
    mass=118.0,      # v1's 110 kg + the top finger, the force sensor and the flange adapter (class)
    wheel=40.0,      # the heaviest wheel and tyre the cell is designed for (class)
)

# ── the wheel wall: on the side wall, wheels standing with their outer faces to the bay ───────────────────────────
WALL = dict(
    frame_back=0.06, bumper=0.04, tyre_w_max=0.30,
    pitch=0.92,                 # along the bay
    cols=7,
    tier_bottom=[0.08, 0.93],         # the lowest point of a tyre in each tier (0.85 m pitch: the largest tyre is 0.77)
    third_tier=1.78,                  # a third tier's, studied and NOT taken (the printout says why)
    z_mid=0.0,                  # the wall's middle along the bay
)
WALL_FACE_X = BAY['half_width'] - WALL['frame_back'] - WALL['bumper'] - WALL['tyre_w_max']   # the widest tyre's outer face


def wheel_points(v):
    """A fleet car's wheels on one side: (name, Z, outer face X, centre height on the lift, centre height on the floor)."""
    half = v['WB'] / 2
    face = v['track'] / 2 + v['w'] / 2
    up = v['R'] + SERVICE_RISE - DROOP
    return [('front', half, face, up, v['R']), ('rear', -half, face, up, v['R'])]


def wall_cells(r_tyre=0.385):
    """Every cell's wheel centre: (tier, column, Z, Y)."""
    out = []
    for t, y0 in enumerate(WALL['tier_bottom']):
        for c in range(WALL['cols']):
            z = WALL['z_mid'] + (c - (WALL['cols'] - 1) / 2) * WALL['pitch']
            out.append((t + 1, c + 1, z, y0 + r_tyre))
    return out


def wrist_for(face_x, y, z, toward):
    """The wrist centre for the head square on a wheel face at (face_x, y, z). toward = -1: the head looks at -X (a wheel
    on the car); +1: it looks at +X (a wheel in the wall)."""
    return (face_x - toward * HEAD['back'], y + HEAD['up'] + ARM['d6'], z)


def reach_of(xr, zc, p):
    """(distance J2 to the wrist centre, plan radius from J1) for the carriage at zc on a track at X = xr."""
    dx, dz = p[0] - xr, p[2] - zc
    rad = math.hypot(dx, dz)
    return math.hypot(rad - ARM['a1'], p[1] - J2_Y), rad


def best_carriage(xr, p, z_lo, z_hi, keep=0.10):
    """The carriage position on [z_lo, z_hi] NEAREST the target along the track that keeps the wrist centre `keep` inside
    the arm's working band; if none does, the one with the most margin. Returns (zc, J2-wrist, plan radius, margin)."""
    best_in, best_any = None, None
    steps = int(round((z_hi - z_lo) / 0.05))
    for i in range(steps + 1):
        zc = z_lo + i * 0.05
        d, rad = reach_of(xr, zc, p)
        margin = min(d - REACH_LO, REACH_HI - d, rad - RADIAL_LO)
        off = abs(zc - p[2])
        if margin >= keep and (best_in is None or off < best_in[0]):
            best_in = (off, zc, d, rad, margin)
        if best_any is None or margin > best_any[0]:
            best_any = (margin, zc, d, rad, margin)
    return (best_in or best_any)[1:] + (best_any[0],)


def study(xr, z_lo, z_hi, verbose=False):
    worst = 9.9
    rows = []
    for key, v in FLEET.items():
        for name, z, face, y_up, y_dn in wheel_points(v):
            for state, y in (('on the lift', y_up), ('on the floor', y_dn)):
                zc, d, rad, m, mx = best_carriage(xr, wrist_for(face, y, z, -1), z_lo, z_hi)
                rows.append((key, f'{name} wheel, {state}', zc, d, rad, mx, zc - z))
                worst = min(worst, mx)
    for t, c, z, y in wall_cells():
        zc, d, rad, m, mx = best_carriage(xr, wrist_for(WALL_FACE_X, y, z, +1), z_lo, z_hi)
        rows.append(('wheel wall', f'tier {t}, column {c}', zc, d, rad, mx, zc - z))
        worst = min(worst, mx)
    if verbose:
        for r in rows:
            print(f'  {r[0]:<20}{r[1]:<26} carriage Z {r[2]:+.2f} ({r[6]:+.2f} from the wheel)  J2-wrist {r[3]:.2f}  plan radius {r[4]:.2f}  best margin on the track {r[5]:+.2f}')
    return worst, rows


def wrist_load():
    g = 9.81
    m = HEAD['mass'] + HEAD['wheel']
    # the head's own centre of mass is under the flange's axis (v1: the tilt axis stands over it); the wheel's is 0.13 m
    # inside its outer face, so HEAD.back + 0.13 ahead of that axis
    bend = HEAD['wheel'] * (HEAD['back'] + 0.13) * g
    return m, bend, bend


# ── the drawing ───────────────────────────────────────────────────────────────────────────────────────────────────
class Svg:
    def __init__(self, w, h, X, Y, S):
        self.X, self.Y, self.S = X, Y, S
        self.o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.0f} {h:.0f}" font-family="Helvetica,Arial,sans-serif" font-size="11">',
                  f'<rect width="{w:.0f}" height="{h:.0f}" fill="#fff"/>']

    def rect(self, x0, x1, y0, y1, fill, stroke='#222', sw=1.0, extra=''):
        X, Y, S = self.X, self.Y, self.S
        self.o.append(f'<rect x="{X(max(x0, x1)):.1f}" y="{Y(max(y0, y1)):.1f}" width="{abs(x1 - x0) * S:.1f}" height="{abs(y1 - y0) * S:.1f}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" {extra}/>')

    def line(self, pts, stroke, sw, extra=''):
        d = ' '.join(f'{self.X(x):.1f},{self.Y(y):.1f}' for x, y in pts)
        self.o.append(f'<polyline points="{d}" fill="none" stroke="{stroke}" stroke-width="{sw:.1f}" stroke-linejoin="round" stroke-linecap="round" {extra}/>')

    def circle(self, x, y, r, fill, stroke, extra=''):
        self.o.append(f'<circle cx="{self.X(x):.1f}" cy="{self.Y(y):.1f}" r="{r * self.S:.1f}" fill="{fill}" stroke="{stroke}" {extra}/>')

    def text(self, x, y, s, size=11, fill='#111', anchor='middle', rot=None):
        tr = f' transform="rotate({rot} {self.X(x):.1f} {self.Y(y):.1f})"' if rot is not None else ''
        self.o.append(f'<text x="{self.X(x):.1f}" y="{self.Y(y):.1f}" text-anchor="{anchor}" font-size="{size}" fill="{fill}"{tr}>{s}</text>')

    def dim(self, xa, xb, y, lab):
        self.line([(xa, y), (xb, y)], '#555', 0.8)
        for xx in (xa, xb):
            self.o.append(f'<line x1="{self.X(xx):.1f}" y1="{self.Y(y) - 4:.1f}" x2="{self.X(xx):.1f}" y2="{self.Y(y) + 4:.1f}" stroke="#555" stroke-width="0.8"/>')
        self.text((xa + xb) / 2, y, lab, size=10, fill='#333')
        self.o[-1] = self.o[-1].replace('<text ', '<text dy="-4" ')

    def save(self, path):
        with open(path, 'w') as f:
            f.write('\n'.join(self.o + ['</svg>']))


def svg_plan(xr, z_lo, z_hi, park_z, path):
    S = 62.0
    hw = BAY['half_width']
    W, H = (2 * hw + 1.6) * S, (BAY['north'] + BAY['south'] + 1.5) * S
    ox, oy = W / 2, (BAY['north'] + 0.8) * S        # +X west is drawn to the LEFT, +Z north UP
    g = Svg(W, H, lambda x: ox - x * S, lambda z: oy - z * S, S)
    g.rect(-hw, hw, -BAY['south'], BAY['north'], '#f4f5f7', '#222', 3)
    for z, lab in ((BAY['north'], 'EXIT DOOR (north)'), (-BAY['south'], 'ENTRANCE DOOR (south)')):
        g.line([(BAY['door_half'], z), (-BAY['door_half'], z)], '#fff', 5)
        g.line([(BAY['door_half'], z), (-BAY['door_half'], z)], '#c0392b', 2, 'stroke-dasharray="7 4"')
        g.text(0, z + (0.22 if z > 0 else -0.38), lab, fill='#c0392b')
    v = FLEET['lucid_gravity_nuro']
    half = v['WB'] / 2
    nose = half + v['FA']
    g.rect(-v['W'] / 2, v['W'] / 2, nose - v['L'], nose, '#dfe6ee', '#34495e', 1.5, 'rx="18"')
    g.text(0, 0.35, 'car on the lift', size=12, fill='#34495e')
    g.text(0, 0.10, '(largest fleet outline, 5.03 x 2.00 m;', size=10, fill='#34495e')
    g.text(0, -0.10, 'every fleet car\'s wheels drawn)', size=10, fill='#34495e')
    for fv in FLEET.values():
        for _, z, face, _, _ in wheel_points(fv):
            for side in (1, -1):
                g.rect(side * (face - fv['w']), side * face, z - fv['R'], z + fv['R'], '#2c3e50', '#111', 0.5, 'opacity="0.35" rx="3"')
    for z in (0.85, -0.85):
        g.circle(0, z, 0.28, 'none', '#7f8c8d', 'stroke-dasharray="4 3"')
    g.text(0, -0.50, 'in-ground lift (kept)', size=10, fill='#7f8c8d')
    z0 = WALL['z_mid'] - WALL['cols'] * WALL['pitch'] / 2
    fy = FLEET['tesla_model_y']
    _, wz, wface, wy, _ = wheel_points(fy)[0]
    cell = [c for c in wall_cells() if c[0] == 2 and c[1] == 3][0]
    jobs = {1: (wrist_for(wface, wy, wz, -1), -1, wface, wz), -1: (wrist_for(WALL_FACE_X, cell[3], cell[2], +1), +1, WALL_FACE_X, cell[2])}
    for side in (1, -1):
        g.rect(side * (xr - 0.55), side * (xr + 0.55), z_lo - 0.75, park_z + 0.75, '#fdf3d0', '#b7950b', 1, 'stroke-dasharray="6 3"')
        g.rect(side * (WALL_FACE_X - 0.02), side * (hw - 0.02), z0, z0 + WALL['cols'] * WALL['pitch'], '#d6eaf8', '#1f618d', 1.5)
        for c in range(WALL['cols']):
            zc = z0 + (c + 0.5) * WALL['pitch']
            g.rect(side * WALL_FACE_X, side * (WALL_FACE_X + 0.265), zc - 0.385, zc + 0.385, '#1b2631', '#000', 0.5, 'rx="3"')
        g.rect(side * (hw - 0.50), side * (hw - 0.05), z0 - 0.80, z0 - 0.15, '#e8daef', '#6c3483', 1)
        p, toward, face, tz = jobs[side]
        zc = best_carriage(xr, p, z_lo, z_hi)[0]
        for zz, op in ((zc, 1.0), (park_z, 0.35)):
            g.circle(side * xr, zz, ARM['rear'], 'none', '#e67e22', f'stroke-dasharray="3 3" opacity="{op}"')
            g.rect(side * (xr - ARM['base_half']), side * (xr + ARM['base_half']), zz - ARM['base_half'], zz + ARM['base_half'], '#f5b041', '#935116', 1.5, f'opacity="{op}" rx="6"')
        g.line([(side * xr, zc), (side * p[0], p[2])], '#d35400', 0.22 * S, 'opacity="0.85"')
        g.circle(side * p[0], p[2], 0.17, '#fff', '#935116')
        # the head's housing, from the wheel's face back
        g.rect(side * face, side * (face - toward * HEAD['length']), tz - 0.30, tz + 0.30, '#566573', '#17202a', 1, 'rx="4" opacity="0.9"')
        g.text(side * xr, park_z + 0.92, 'arm parked', size=10, fill='#935116')
    g.text(1.95, wz + 0.55, 'west arm at a front wheel', size=10, fill='#17202a')
    g.text(-2.35, cell[2] + 0.50, 'east arm at a wall cell', size=10, fill='#17202a')
    g.text(xr, z_lo - 1.0, 'in-floor track', size=10, fill='#7d6608')
    g.text(-xr, z_lo - 1.0, 'in-floor track', size=10, fill='#7d6608')
    g.text(hw + 0.2, WALL['z_mid'], f'WHEEL WALL (west): {WALL["cols"]} columns x 2 tiers', size=10, fill='#1f618d', rot=-90)
    g.text(-(hw + 0.2), WALL['z_mid'], f'WHEEL WALL (east): {WALL["cols"]} columns x 2 tiers', size=10, fill='#1f618d', rot=90)
    g.text(hw - 0.28, z0 - 1.0, 'tool station', size=9, fill='#6c3483')
    g.text(-(hw - 0.28), z0 - 1.0, 'tool station', size=9, fill='#6c3483')
    g.rect(hw - 0.85, hw - 0.05, BAY['north'] - 0.55, BAY['north'] - 0.05, '#d5d8dc', '#222', 1)
    g.text(hw - 0.45, BAY['north'] - 0.75, 'bay cabinet', size=9)
    g.rect(hw - 1.55, hw - 0.95, BAY['north'] - 0.60, BAY['north'] - 0.05, '#d5d8dc', '#222', 1)
    g.rect(-(hw - 0.95), -(hw - 1.55), BAY['north'] - 0.60, BAY['north'] - 0.05, '#d5d8dc', '#222', 1)
    g.text(hw - 1.25, BAY['north'] - 0.80, 'arm controller', size=9)
    g.text(-(hw - 1.25), BAY['north'] - 0.80, 'arm controller', size=9)
    g.rect(-(hw - 0.05), -(hw - 0.51), BAY['north'] - 0.49, BAY['north'] - 0.05, '#d5d8dc', '#222', 1)
    g.text(-(hw - 0.30), BAY['north'] - 0.70, 'lift power unit', size=9)
    g.dim(0, xr, -4.55, f'{xr:.2f} m')
    g.text(xr / 2, -4.80, 'drive line to track', size=9, fill='#333')
    g.dim(xr, hw, -4.55, f'{hw - xr:.2f} m')
    g.dim(1.0, xr - 0.55, -5.25, f'{xr - 0.55 - 1.0:.2f} m walkway')
    g.dim(-hw, hw, -6.2, f'{2 * hw:.2f} m between the walls (the narrower half-bay, both sides)')
    g.text(0, BAY['north'] + 0.55, 'OTTO-TIRE v2: plan of one service bay, to scale (north up, west left)', size=14)
    g.save(path)


def svg_section(xr, path):
    """Looking north along the bay at a front axle: the car on the lift, both arms at their wheels, the wheel walls."""
    S = 110.0
    hw = BAY['half_width']
    W, H = (2 * hw + 1.0) * S, 4.4 * S
    ox, oy = W / 2, 3.75 * S
    g = Svg(W, H, lambda x: ox - x * S, lambda y: oy - y * S, S)
    g.line([(hw + 0.3, 0), (-hw - 0.3, 0)], '#222', 3)
    v = FLEET['tesla_model_y']
    face = v['track'] / 2 + v['w'] / 2
    yc = v['R'] + SERVICE_RISE - DROOP
    body_lo = 0.17 + SERVICE_RISE
    g.rect(-v['W'] / 2, v['W'] / 2, body_lo, body_lo + 1.45, '#dfe6ee', '#34495e', 1.5, 'rx="40"')
    g.text(0, 1.5, 'Tesla Model Y, lifted 0.50 m', size=11, fill='#34495e')
    g.rect(-0.10, 0.10, -0.32, SERVICE_RISE + 0.12, '#95a5a6', '#555', 1)
    for side in (1, -1):
        g.rect(side * hw, side * (hw + 0.12), 0, 3.4, '#bfc5cc', '#222', 1)
        g.rect(side * (xr - 0.55), side * (xr + 0.55), -0.32, 0.0, '#fdf3d0', '#b7950b', 1)
        g.rect(side * (xr - 0.50), side * (xr + 0.50), 0.0, DECK, '#b7950b', '#7d6608', 1)
        g.rect(side * (xr - ARM['base_half']), side * (xr + ARM['base_half']), DECK, DECK + 0.40, '#f5b041', '#935116', 1.5, 'rx="5"')
        for y0 in WALL['tier_bottom']:
            g.rect(side * WALL_FACE_X, side * (WALL_FACE_X + 0.265), y0, y0 + 0.77, '#1b2631', '#000', 0.5, 'rx="8"')
            g.rect(side * (WALL_FACE_X - 0.03), side * (hw - 0.01), y0 - 0.05, y0, '#1f618d', '#154360', 1)
        g.rect(side * (hw - 0.07), side * (hw - 0.01), 0, 1.95, '#1f618d', '#154360', 1)
        g.rect(side * (face - v['w']), side * face, yc - v['R'], yc + v['R'], '#1b2631', '#000', 0.5, 'rx="8"')
        # the arm, elbow up, in the vertical plane through J1 (it stands square to this wheel)
        wx, wy, _ = wrist_for(face, yc, 0, -1)
        j2x = xr - ARM['a1']
        d = math.hypot(j2x - wx, wy - J2_Y)
        a, b = ARM['a2'], FOREARM
        q = math.atan2(wy - J2_Y, j2x - wx) + math.acos(max(-1, min(1, (a * a + d * d - b * b) / (2 * a * d))))
        ex, ey = j2x - a * math.cos(q), J2_Y + a * math.sin(q)
        g.line([(side * xr, DECK + 0.40), (side * j2x, J2_Y), (side * ex, ey), (side * wx, wy)], '#d35400', 0.20 * S, 'opacity="0.9"')
        for px, py in ((j2x, J2_Y), (ex, ey), (wx, wy)):
            g.circle(side * px, py, 0.07, '#fff', '#935116')
        # the flange and the hanging head: its housing behind the wheel's face, round the spindles' axis
        g.rect(side * (wx - 0.10), side * (wx + 0.10), wy - ARM['d6'] - 0.085, wy - ARM['d6'], '#7f8c8d', '#17202a', 1)
        g.rect(side * face, side * (face + HEAD['length']), yc - 0.38, yc + 0.32, '#566573', '#17202a', 1, 'rx="5" opacity="0.92"')
        g.text(side * (face + 0.42), yc - 0.50, 'wheel head', size=10, fill='#17202a')
    g.dim(face, xr, 3.05, f'{xr - face:.2f} m wheel face to track')
    g.dim(xr, WALL_FACE_X, 3.05, f'{WALL_FACE_X - xr:.2f} m')
    g.text(0, 3.55, 'OTTO-TIRE v2: section looking north at a front axle, to scale (west left)', size=14)
    g.text(xr, -0.50, f'in-floor track, carriage deck {DECK:.2f} m', size=10, fill='#7d6608')
    g.text(-xr, -0.50, 'in-floor track', size=10, fill='#7d6608')
    g.text(hw - 0.55, 2.10, 'wheel wall, 2 tiers', size=10, fill='#1f618d')
    g.text(-(hw - 0.55), 2.10, 'wheel wall, 2 tiers', size=10, fill='#1f618d')
    g.save(path)


if __name__ == '__main__':
    print(f'arm (class): J2-wrist straight {REACH_MAX:.3f} m, working band {REACH_LO:.2f} to {REACH_HI:.2f} m, J2 at {J2_Y:.2f} m')
    print(f'wheel wall: the widest tyre\'s outer face at X {WALL_FACE_X:.3f}')
    print('\ntrack position sweep (worst margin over every fleet wheel, lifted and lowered, and every wall cell):')
    half_span = WALL['cols'] * WALL['pitch'] / 2
    z_lo, z_hi = -(half_span + 0.35), half_span + 0.35
    chosen = None
    for i in range(0, 13):
        xr = 2.50 + 0.05 * i
        worst, _ = study(xr, z_lo, z_hi)
        rear = WALL_FACE_X - (xr + ARM['rear'])
        walk = (xr - 0.55) - 1.0
        door = (xr - ARM['base_half']) - BAY['door_half']
        print(f'  track X {xr:.2f}: reach margin {worst:+.3f} m, rear swing to the wheels {rear:+.3f} m, walkway {walk:.2f} m, base inside the door line by {max(0, -door):.2f} m')
        if chosen is None and rear >= 0.10 and worst > 0:
            chosen = xr
    xr = 2.70
    print(f'\nchosen track X {xr:.2f} m; carriage travel {z_lo:+.2f} to {z_hi:+.2f} m; every target:')
    worst, rows = study(xr, z_lo, z_hi, verbose=True)
    print(f'worst reach margin {worst:+.3f} m')
    t3 = wrist_for(WALL_FACE_X, WALL['third_tier'] + 0.385, 0.0, +1)
    print(f'a third tier (tyres from {WALL["third_tier"]:.2f} m up): best margin {best_carriage(xr, t3, z_lo, z_hi)[4]:+.3f} m, the arm nearly straight up with its full load: not taken')
    m, mf, mj5 = wrist_load()
    print(f'\nwrist load: {m:.0f} kg of {ARM["payload"]:.0f} kg ({100 * m / ARM["payload"]:.0f} %); static bending moment with the heaviest wheel {mf:.0f} N m of {ARM["j5_nm"]:.0f} N m ({100 * mj5 / ARM["j5_nm"]:.0f} %)')
    print(f'final torque on the floor, one spindle at a time: 175 N m more bending on the wrist ({100 * (mf + 175) / ARM["j5_nm"]:.0f} % in all)')
    out = os.path.join(os.path.dirname(__file__), '..', '..', 'docs', 'otto-tire-v2')
    os.makedirs(out, exist_ok=True)
    park = z_hi + 1.25
    svg_plan(xr, z_lo, z_hi, park, os.path.join(out, 'plan.svg'))
    svg_section(xr, os.path.join(out, 'section.svg'))
    print(f'park at Z {park:+.2f}; drawings in docs/otto-tire-v2/')
