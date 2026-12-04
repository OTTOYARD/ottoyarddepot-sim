"""OTTO-TIRE v2: the service bay's wheel cell, to make. Two robot arms and a wheel wall (docs/OTTO-TIRE-V2-DESIGN.md).

Chase, 2026-12-03: "when tires are taken off of the vehicle, there's no way to return them to a rack. There's also no rack
or storage with tires on them for robotic arms to select tires ... we need actual arms instead of a full apparatus or
arch". And 2026-12-04: "Stage 1 then stage 2, go build the CAD".

It replaced v1 (tire_bay.py, the portal machine) in the yard on 2026-12-04; tire_bay.py stays as the library of the parts
it shares. It keeps v1's
lift and v1's wheel head and draws everything else new:

  THE LIFT      v1's in-ground twin-post lift, unchanged (tire_bay.build_lift).
  THE TRACKS    one each side of the car, in a covered pit in the floor: 2 profile rails 0.80 m apart, a rack, a cable
                chain in a trench between them, and flush covers a person walks on. A carriage runs on each: 2 legs come
                up through 2 slots in the covers and carry a deck 0.12 m over the floor.
  THE ARMS      a bought 6-axis arm of the 210 kg, 2.65 m class on each deck, drawn as its links' envelopes (the class
                dimensions of tireCellSpec.ARM; the joints are the arm's own, TB_J1 to TB_J6). It is the hollow-wrist
                kind of its class, so the head's lines run inside it and out through its flange.
  THE HEAD      v1's wheel head (tire_bay._head_body, _cluster, _cover, _grip) under the arm's flange on a hanger and a
                6-axis force sensor, with a top finger and a tyre pressure sensor reader added.
  THE WALL      on each side wall, 7 columns by 2 tiers of cradles: 14 wheels a side.
  THE TOOLS     on each side, north of the wall: a socket post (3 rings: the head's own set, the second set, the torque
                check), a reject tray and 2 cover nests.
  STAGE 2       a covered recess in the floor on the centre line, and its conduit: the turn stand bolts in later.
  THE CONTROL   the bay's cabinet, the lift's power unit and their pit as v1's; the 2 arms' controller cabinets east of
                the exit door; the conduits under the slab; the safety scanners and the emergency stop.

FRAME: the bay's, as v1's: origin at the lift mark on the floor, +X WEST, +Y up, +Z NORTH (the exit door). Millimetres.
The WEST arm is 'W'. Each side's fixed parts stand in that side's OUT frame: x out from the drive line (|X|), y up; the
east side is the west side turned a half turn about the bay's vertical axis, so the two sides are the same parts.

Every bought part's class size is an ASSUMPTION until its maker's sheet replaces it; cad/SOURCES.md (OTTO-TIRE v2) holds
the sources. No product name reaches the screen (AGENTS.md): names stay in comments.
"""
from __future__ import annotations

import math

import cadquery as cq
from cadquery import Location

from .. import std
from ..core import Model, Node, loc
from ..flex import Anchor, FlexDef
from . import tire_bay as tb
from .tire_bay import M, anchor_bolt, bx, conduit, cyl_x, cyl_y, cyl_z, gearbox, mk, pinion, pipe, rack_bar, servo_motor

SIDES = (('W', 0), ('E', 180))


def build(spec: dict) -> Model:
    T = spec['tire']
    C = spec['tireCell']
    m = Model('tire_cell', 'OTTO-TIRE v2',
              'Service bay frame: origin at the bay\'s lift mark on the floor (where each car\'s axle midpoint stops), +Y up, '
              '+X west, +Z north (toward the exit). The cell at rest: both carriages parked north of the car, the heads '
              'facing the wall, rams down, lift arms stowed.')
    m.yard_deck_y = 0.0
    _subsystems(m, T, C)
    bay = m.root.child('Bay', sub='LIFT')
    holes = tb.build_lift(m, bay, T)
    sides = {}
    for side, turn in SIDES:
        out = bay.child(f'Side{side}', loc(ry=turn), sub='TRACK')
        sides[side] = out
        holes += [h.rotate((0, 0, 0), (0, 1, 0), turn) for h in build_track(m, out, side, C)]
        car = build_carriage(m, out, side, C)
        build_arm(m, car, side, T, C)
        build_wall(m, out, side, C)
        build_tools(m, out, side, T, C)
    holes += build_turn_recess(m, bay, C)
    holes += build_control(m, bay, sides, T, C)
    tb._slab(m, bay, T, holes)
    build_cables(m, T, C, spec['site'])
    return m


# ════════════════════════════════════════════════════════════════════════════ THE SUBSYSTEMS ═══
def _subsystems(m: Model, T: dict, C: dict) -> None:
    A, K, W = C['arm'], C['track'], C['wall']
    v1 = Model('tmp', 'tmp', 'tmp')
    tb._subsystems(v1, T)
    keep = lambda sid: m.subsystems.__setitem__(sid, {**v1.subsystems[sid], 'order': len(m.subsystems)})     # noqa: E731
    keep('LIFT')
    keep('ARMS')
    keep('PADS')
    keep('HYD')
    m.subsystem('TRACK', 'Arm tracks', 'Carries each arm along the bay, from the car\'s wheels to the wall and the tools.',
                how=['Each track lies in a pit in the floor: 2 rails, a rack, and a cable chain in a trench between them.',
                     'Covers close the pit flush with the floor, so a person walks over it. Brush strips close the 3 slots.',
                     'The carriage\'s 2 legs come up through 2 slots and carry its deck over the floor.',
                     'A servo motor under the cover drives a pinion along the rack.'],
                specs={'travel': f'{K["travelFrom"]:.1f} to {K["travelTo"]:.1f} m along the bay', 'speed': f'{K["mps"]:g} m/s (class)',
                       'rails': 'size 45, 0.80 m apart', 'pit': f'{2 * K["pitHalfW"]:.2f} m wide, {K["pitDepth"]:.2f} m deep, '
                       f'{K["pitTo"] - K["pitFrom"]:.1f} m long'}, group='Motion')
    m.subsystem('ARM', 'Robot arms', 'Carries the wheel head to each wheel, to the wall and to the tools.',
                how=['A bought 6-axis industrial arm stands on each carriage. The model draws its links as envelopes.',
                     'It reaches a wheel on the car and a cell of the wall from one place on its track.',
                     'Its wrist is hollow: the head\'s cables run inside the arm and out through its flange.',
                     'Its own controller, in its cabinet at the north wall, drives its 6 joints and the track\'s motor.'],
                specs={'class': f'{A["payloadKg"]} kg payload, 2.65 m reach, {A["massKg"]} kg (ASSUMPTION)',
                       'load': 'the head (110 kg), its hanger and sensor (20 kg) and a wheel (40 kg or less): 170 kg',
                       'wrist moment': f'about 270 N m with the widest wheel, of {A["j5Nm"]} N m rated'}, group='Motion')
    m.subsystem('HANG', 'Head hanger and force sensor', 'Hangs the wheel head under the arm\'s flange and feels the forces on it.',
                how=['A 6-axis force sensor sits between the flange and the hanger.',
                     'With it the arm feels the wheel touch the hub and the studs, and pushes the wheel on gently.',
                     'It also weighs each wheel, so the cell knows a wheel is in the grip.'],
                specs={'sensor': '6 axes, 190 mm, hollow (class, ASSUMPTION)'}, group='Head')
    for sid in ('HEAD', 'NUTS', 'COVER', 'GRIP', 'VISION'):
        keep(sid)
    m.subsystems['HEAD']['how'] = ['It hangs level under the arm\'s flange, on a hanger and a force sensor.',
                                   'The arm turns it to the car or to the wall and sets the wheel\'s camber and toe.',
                                   'The tightening torque stays inside the head: the grip holds the wheel while the nutrunners turn.']
    m.subsystem('FINGER', 'Top finger', 'Holds the tyre at its top, so a wheel cannot tip out of the grip while the arm carries it.',
                how=['A pad on an electric slide comes down onto the tread over the head\'s axis.',
                     'With the 2 rollers under the wheel\'s centre it holds the tyre at 3 points.',
                     'A reader beside it reads the wheel\'s tyre pressure sensor, so the cell knows which wheel it holds.'],
                specs={'travel': f'{C["finger"]["to"] * 1000:.0f} to {C["finger"]["from"] * 1000:.0f} mm above the head\'s axis'}, group='Head')
    m.subsystem('HEADDRV', 'Head drive box', 'Drives the head\'s 5 nutrunners and its small motors from the arm\'s forearm.',
                how=['The box rides on the forearm, where the arm\'s maker allows a load.',
                     'So only a supply cable and a network cable run from the carriage up the arm to it.'], group='Control')
    m.subsystem('WALL', 'Wheel wall', 'Stores the wheels: the ones that came off a car, and new ones for the next cars.',
                how=[f'Each side wall has {W["cols"]} columns by 2 tiers of cradles: 14 wheels a side, 28 in the bay.',
                     'A wheel stands on 2 free rollers with its outer face to the bay.',
                     'The floor tier takes the wheels that come off. A person rolls them out and rolls new wheels in.',
                     'The upper tier holds the new wheels. One of its cells is where a wheel waits in a rotation.',
                     'A sensor sees a wheel in each cell.'],
                specs={'cells': f'{2 * W["cols"] * 2} ({W["cols"]} columns x 2 tiers x 2 sides)', 'pitch': f'{W["pitch"]:.2f} m',
                       'largest wheel': f'{2 * W["tyreRMax"] * 1000:.0f} mm x {W["tyreWMax"] * 1000:.0f} mm'}, group='Racks')
    m.subsystem('TOOLS', 'Tool stations', 'Holds what the head changes and checks: its second socket set, the covers, its torque.',
                how=['Ring A takes the head\'s 21 mm sockets. Ring B holds the 17 mm set.',
                     'Ring C is the torque check: 5 hex stubs on torque sensors. The nutrunners tighten against them once a day.',
                     'A removed aero cover waits in a nest. There are 2 nests a side, one for each axle in a rotation.',
                     'A nut or bolt the head will not put back is dropped in the reject tray.'], group='Racks')
    m.subsystem('TURN', 'Stage 2 recess', 'Keeps a place in the floor for the turn stand that will swap wheels from side to side.',
                how=['A covered pan on the centre line, north of the car, with a conduit to the bay\'s cable pit.',
                     'In stage 1 its cover is flush with the floor and a car drives over nothing: no tyre crosses it.',
                     'In stage 2 the turn stand bolts into the pan (docs/OTTO-TIRE-V2-DESIGN.md, 11.4).'],
                specs={'pan': f'{2 * C["turnStand"]["r"]:.2f} m across, {C["turnStand"]["depth"]:.2f} m deep'}, group='Structure')
    m.subsystem('CONTROL', 'Control and power', 'Feeds the cell from the depot\'s 480 V and controls it.',
                how=['The bay\'s cabinet stands against the north wall, west of the exit door, with the lift\'s power unit.',
                     'Each arm\'s controller cabinet stands east of the door. The bay cabinet feeds both.',
                     'Conduits under the slab carry every line: to each track\'s pit, to the lift, to the walls and the scanners.',
                     'In each pit the lines lie in a tray to the cable chain, and the chain carries them to the carriage.'],
                specs={'supply': '480 V, 3 phase, 60 Hz', 'safety': 'PL d, category 3 (ISO 13849-1)'}, group='Control')
    m.subsystem('SAFETY', 'Safety', 'Stops the cell when a person is in the bay, and on any emergency stop.',
                how=['2 floor scanners at opposite corners watch the whole floor.',
                     'The doors\' closed contacts keep the cell from running with a door open.',
                     'Each arm\'s controller limits its speed and its space (its maker\'s safe motion functions).',
                     'A person loads the wall only when no car is in the bay and both arms are parked.'],
                specs={'level': 'PL d, category 3 (ISO 13849-1), as ISO 10218-2 asks of a robot cell'}, group='Control')


# ═══════════════════════════════════════════════════════════════════════════════ THE TRACKS ═══
# One track in its side's OUT frame (x out from the drive line, z along the bay). Its section, from the track's centre CX:
#   the pit pan           CX -/+ 500, its floor's top at FL; a trench in its middle, floor TF, for the cable chain
#   2 rails (size 45)     at CX -/+ 400, on bed bars; the rack beside the inner one (toward the car), teeth to the centre
#   2 bearer walls        at CX - 195 and CX + 250: with the trench's walls they carry the covers
#   the covers            12 mm, flush: 2 outer strips, 2 inner plates; slots at the 2 rails (50) and the centre (70)
#   the tray              on the pit's floor between the trench and the outer bearer: the lines from the conduits to the chain
CX = 2700.0
GAUGE = 400.0                    # each rail from the track's centre
COVER_T = 12.0
SLOT = 25.0                      # a leg slot's half width
CSLOT = 35.0                     # the centre slot's half width
BEARER = (-195.0, 250.0)         # the 2 bearer walls' middles from CX
TRAY_X = (110.0, 200.0)          # the 2 conduits' places in the pit's end wall, from CX: power (63 mm) and data (50 mm)
CHAIN_R = 200.0                  # the chain's bend radius
ZA = 430.0                       # the chain's fixed end (out frame z): its moving end is ZA + the carriage's place
POST_Z = 430.0                   # the carriage's chain post, from the carriage's middle (out frame z)
A_Y = -285.0                     # the conduits into the pit's end wall
# The chain's lines (id stem, name, outside mm). ASSUMPTION (class sizes): the arm maker's motor cable 26 mm and data
# cable 12 mm for a track of this length; a 4G2.5 servo cable 13 mm for the track's motor; a 4G2.5 feeder 11 mm and an
# EtherCAT cable 7 mm for the head's drive box.
CHAIN_LINES = [('AMC', 'Arm motor cable', 26.0), ('ADC', 'Arm data cable', 12.0), ('TMC', 'Track motor cable', 13.0),
               ('HFD', 'Head drive box feeder 480 V, 4G2.5', 11.0), ('HEC', 'Head EtherCAT', 7.0)]


def _levels(C: dict) -> dict:
    K = C['track']
    fl = -K['pitDepth'] * M + 6.0                      # the pan's floor, its top
    fill = std.chain_fill([d for (_, _, d) in CHAIN_LINES], [])
    ch = std.chain_size('heavy', fill, max(d for (_, _, d) in CHAIN_LINES), CHAIN_R)
    top = -COVER_T - 24.0                              # the upper run's top: clear under the covers and the post
    y_up = top - ch['ha'] / 2
    y_lo = y_up - 2 * CHAIN_R
    # the trench's floor is 9 mm under the lower run: the links tip in the bend
    return {'FL': fl, 'ch': ch, 'fill': fill, 'yUp': y_up, 'yLo': y_lo, 'TF': y_lo - ch['ha'] / 2 - 9.0, 'tw': ch['ba'] / 2 + 10.0,
            'bed': fl + 40.0, 'railTop': fl + 40.0 + 38.0, 'blkTop': fl + 40.0 + 60.0}


def build_track(m: Model, out: Node, side: str, C: dict) -> list:
    """One track's fixed parts. Returns the slab's hole for its pit (out frame)."""
    K = C['track']
    Lv = _levels(C)
    FL, TF, tw = Lv['FL'], Lv['TF'], Lv['tw']
    z0, z1 = K['pitFrom'] * M, K['pitTo'] * M
    hw = K['pitHalfW'] * M
    zs = -1 if side == 'W' else 1                      # the chain's lower run leaves its fixed end this way (out frame z)
    # ── the pan: a welded steel liner, its trench, the cover ledges along its walls, the conduits' holes in its ends ───
    pan = bx(CX - hw, CX + hw, FL - 6, 0, z0, z1).cut(bx(CX - hw + 6, CX + hw - 6, FL, 1, z0 + 6, z1 - 6))
    pan = pan.union(bx(CX - tw - 6, CX + tw + 6, TF - 6, FL - 6, z0, z1)).cut(bx(CX - tw, CX + tw, TF, FL + 1, z0 + 6, z1 - 6))
    for sx in (-1, 1):                                  # the trench's walls stand on to the covers' underside
        wall = bx(CX + sx * tw, CX + sx * (tw + 6), FL, -COVER_T, z0 + 6, z1 - 6) if sx > 0 else bx(CX - tw - 6, CX - tw, FL, -COVER_T, z0 + 6, z1 - 6)
        pan = pan.union(wall)
        led = bx(CX + sx * (hw - 60), CX + sx * (hw - 6), -COVER_T - 8, -COVER_T, z0 + 6, z1 - 6) if sx > 0 else \
            bx(CX - hw + 6, CX - hw + 60, -COVER_T - 8, -COVER_T, z0 + 6, z1 - 6)
        pan = pan.union(led)
    pan = pan.cut(bx(CX + tw - 1, CX + tw + 7, FL, 1, 60, 800))                       # the lines' way from the tray into the trench
    for ze in (z0, z1):
        pan = pan.cut(cyl_z(32.0, ze - 1 if ze == z0 else ze - 7, ze + 7 if ze == z0 else ze + 1, x=CX + TRAY_X[0], y=A_Y))
        pan = pan.cut(cyl_z(25.5, ze - 1 if ze == z0 else ze - 7, ze + 7 if ze == z0 else ze + 1, x=CX + TRAY_X[1], y=A_Y))
    m.place(out, mk(m, 'TB-TPN', 'Track pit pan, welded steel', pan, 'steel_s355', 'structure', 'welded plate 6 mm, in sections',
                    f'{2 * hw:.0f} x {-FL + 6:.0f} x {z1 - z0:.0f}, trench {2 * tw:.0f} x {FL - TF:.0f}', 'S235, hot-dip galvanised',
                    'Lines the pit the track lies in, cast into the slab. Its middle trench holds the cable chain, and its ledges '
                    'carry the outer covers.', {'ends': 'a 63 mm and a 50 mm conduit hole in each end; the 2 not used are plugged',
                                                'drain': 'a drain point at its low end, to the bay\'s floor drain (the building\'s)'}),
            Location(), (0, -400, 0), 'TRACK')
    # ── the 2 bed bars, the 2 rails with their screws and end stops, the rack ─────────────────────────────────────────
    w45, h45, bw45, bh45, bl45, p45, sc45 = std.RAIL[45]
    rl = z1 - z0 - 200.0
    bed = mk(m, 'TB-TBD', 'Rail bed bar, steel, machined top', bx(-50, 50, FL, Lv['bed'], -rl / 2 - 20, rl / 2 + 20), 'steel', 'structure',
             'flat bar 100 x 40, in sections', f'100 x 40 x {rl + 40:.0f}', 'S355, top milled flat',
             'Carries a rail on the pan\'s floor. It is grouted level and bolted through the pan into the slab.', {})
    rail = std.rail(45, rl)
    n45 = int(rl // p45)
    rs = std.shcs(sc45, 45, '12.9', 'Fastens a track rail to its bed bar.')
    stop = mk(m, 'TB-TES', 'Rail end stop, steel with a rubber face', bx(-30, 30, Lv['railTop'], Lv['railTop'] + 50, -20, 20), 'steel_yellow',
              'structure', 'machined block', '60 x 50 x 40', 'S355, NBR face', 'Stops a carriage that runs past its travel. It is clamped '
              'on the rail\'s end.', {})
    for sx in (-1, 1):
        xr = CX + sx * GAUGE
        m.place(out, bed, loc(xr, 0, 0), (sx * 120, -200, 0), 'TRACK')
        m.place(out, rail, loc(xr, Lv['bed'], 0), (sx * 120, -100, 0), 'TRACK')
        for i in range(n45):
            zz = -rl / 2 + (rl - (n45 - 1) * p45) / 2 + i * p45
            m.place(out, rs, std.orient((xr, Lv['bed'] + h45 * 0.55, zz), (0, -1, 0)), (sx * 120, -40, 0), 'TRACK')
        for ze in (-rl / 2 + 20, rl / 2 - 20):
            m.place(out, stop, loc(xr, 0, ze), (sx * 120, 40, 0), 'TRACK')
    rk = rack_bar(m, 'TB-GRT', 4, rl, 35.0, 40.0, 'The carriage\'s pinion rolls along it: the track\'s drive.')
    m.place(out, rk, loc(CX - GAUGE + 50, FL + 34.0, -rl / 2), (-60, -60, 0), 'TRACK')
    # ── the 2 bearer walls ─────────────────────────────────────────────────────────────────────────────────────
    bw = mk(m, 'TB-TBW', 'Cover bearer wall, steel', bx(-5, 5, FL, -COVER_T, z0 + 10, z1 - 10), 'steel_s355', 'structure', 'plate 10 mm, in sections',
            f'10 x {-COVER_T - FL:.0f} x {z1 - z0 - 20:.0f}', 'S235, hot-dip galvanised', 'Carries the inner covers between a rail\'s slot and '
            'the trench.', {})
    for dx in BEARER:
        m.place(out, bw, loc(CX + dx, 0, 0), (0, -150, 0), 'TRACK')
    # ── the covers and the brush strips ───────────────────────────────────────────────────────────────────────
    co_w = hw - 6 - GAUGE - SLOT
    co = mk(m, 'TB-TCO', 'Track cover, outer strip, checker plate', bx(0, co_w, -COVER_T, 0, z0 + 6, z1 - 6), 'steel_s355', 'structure',
            'checker plate 12 mm, in 1.9 m sections', f'{co_w:.0f} x {z1 - z0 - 12:.0f}', 'S235, galvanised, R11 slip',
            'Closes the pit between its wall and a rail\'s slot, flush with the floor.', {})
    m.place(out, co, loc(CX - hw + 6, 0, 0), (-80, 150, 0), 'TRACK')
    m.place(out, co, loc(CX + GAUGE + SLOT, 0, 0), (80, 150, 0), 'TRACK')
    ci_w = GAUGE - SLOT - CSLOT
    ci = mk(m, 'TB-TCI', 'Track cover, inner plate, checker plate', bx(0, ci_w, -COVER_T, 0, z0 + 6, z1 - 6), 'steel_s355', 'structure',
            'checker plate 12 mm, in 1.9 m sections', f'{ci_w:.0f} x {z1 - z0 - 12:.0f}', 'S235, galvanised, R11 slip',
            'Closes the pit between a rail\'s slot and the centre slot, flush with the floor. It lies on a bearer wall and on '
            'the trench\'s wall, and is screwed to both.', {'load': 'a person and a wheel trolley: 5 kN on any 0.2 m square (ASSUMPTION)'})
    m.place(out, ci, loc(CX - GAUGE + SLOT, 0, 0), (-30, 220, 0), 'TRACK')
    m.place(out, ci, loc(CX + CSLOT, 0, 0), (30, 220, 0), 'TRACK')
    br = mk(m, 'TB-TBR', 'Slot brush strip', bx(0, 10, -COVER_T, 0, z0 + 6, z1 - 6), 'pa66', 'structure', 'catalogue part (strip brush in a holder)',
            f'10 x 12 x {z1 - z0 - 12:.0f}', 'PA bristles', 'Closes a slot beside the carriage\'s leg or post, so no foot, nut or wheel '
            'weight falls in.', {}, 'buy')
    for xe in (CX - GAUGE - SLOT, CX - GAUGE + SLOT - 10, CX + GAUGE - SLOT, CX + GAUGE + SLOT - 10, CX - CSLOT, CX + CSLOT - 10):
        m.place(out, br, loc(xe, 0, 0), (0, 280, 0), 'TRACK')
    # ── the chain's glide ledges (where the upper run reaches back past the fixed end), the fixed end, the tray ─────────
    gl_len = 3990.0
    gl = mk(m, 'TB-TGL', 'Chain glide ledge, stainless', bx(0, 25, Lv['yUp'] - Lv['ch']['ha'] / 2 - 10, Lv['yUp'] - Lv['ch']['ha'] / 2, -gl_len / 2, gl_len / 2),
            'ss304', 'structure', 'flat bar 25 x 10', f'25 x 10 x {gl_len:.0f}', '1.4301', 'Carries the chain\'s upper run where it reaches '
            'back past its fixed end. Elsewhere the upper run glides on the lower run.', {})
    gz = ZA - zs * (60 + gl_len / 2)
    m.place(out, gl, loc(CX - tw, 0, gz), (0, 60, 0), 'TRACK')
    m.place(out, gl, loc(CX + tw - 25, 0, gz), (0, 60, 0), 'TRACK')
    ch = Lv['ch']
    fe = mk(m, 'TB-TCF', 'Chain end bracket, fixed', bx(-ch['ba'] / 2, ch['ba'] / 2, TF, Lv['yLo'] + ch['ha'] / 2, 0, 12), 'ss304', 'structure',
            'bent plate', f'{ch["ba"]:g} x {ch["ha"]:g}', '1.4301', 'Holds the chain\'s fixed end to the trench\'s floor.', {})
    m.place(out, fe, loc(CX, 0, ZA - (12 if zs > 0 else 0)), (0, -60, 0), 'TRACK')
    t0, t1 = (600.0, z1 - 6) if side == 'W' else (z0 + 6, 260.0)     # from the pit's north end to the trench's notch
    tl = t1 - t0
    tray = bx(-70, 70, FL, FL + 4, 0, tl).union(bx(-70, -66, FL, FL + 60, 0, tl)).union(bx(66, 70, FL, FL + 60, 0, tl))
    m.place(out, mk(m, f'TB-TTR{tl:.0f}', 'Pit cable tray, stainless', tray, 'ss304', 'structure', 'folded sheet 4 mm',
                    f'140 x 60 x {tl:.0f}', '1.4301', 'Carries the lines along the pit\'s floor from the conduits in its north end to the '
                    'cable chain\'s fixed end.', {}), loc(CX + (TRAY_X[0] + TRAY_X[1]) / 2, 0, t0), (0, -80, 0), 'CONTROL')
    return [bx(CX - hw, CX + hw, FL - 6, 1, z0, z1)]


# ═════════════════════════════════════════════════════════════════════════════ THE CARRIAGE ═══
def build_carriage(m: Model, out: Node, side: str, C: dict) -> Node:
    """The carriage in its own frame: origin on the track's centre at the floor, +x toward the car, +y up. Its joint value
    is its place along the bay (the bay's Z, metres)."""
    K = C['track']
    Lv = _levels(C)
    FL, ch = Lv['FL'], Lv['ch']
    zs = -1 if side == 'W' else 1
    car = out.child(f'Carriage{side}', loc(CX, 0, 0, ry=180), sub='TRACK',
                    joint={'name': f'TB_TRACK_{side}', 'axis': [0, 0, -1 if side == 'W' else 1], 'limits': [K['travelFrom'], K['travelTo']],
                           'kind': 'prismatic', 'stowed': K['park']})
    dy = K['deckY'] * M
    hl, hwd = K['carriageHalfL'] * M, K['carriageHalfW'] * M
    w45, h45, bw45, bh45, bl45, p45, sc45 = std.RAIL[45]
    # ── the deck: the arm's base plate stands on it ────────────────────────────────────────────────────────────────
    deck = bx(-hwd, hwd, dy - 40, dy, -hl, hl)
    for (x, z) in ARM_BOLTS:
        deck = deck.cut(cyl_y(std.HOLE[20] / 2 - 2, dy - 41, dy + 1, x=x, z=z))
    for sx in (-1, 1):
        for z in LEG_SCREWS:
            deck = deck.cut(cyl_y(std.HOLE[16] / 2, dy - 41, dy + 1, x=sx * GAUGE, z=z))
    pzc = -POST_Z                                       # the chain post, carriage frame z (out frame +POST_Z)
    deck = deck.cut(cyl_y(40, dy - 41, dy + 1, z=pzc))
    m.place(car, mk(m, 'TB-TDK', 'Carriage deck, steel plate', deck, 'steel_yellow', 'structure', 'plate 40 mm, machined', f'{2 * hwd:.0f} x {2 * hl:.0f} x 40',
                    'S355', 'Carries the arm over the floor. The arm\'s base plate bolts to it, and its 2 legs bolt under it.',
                    {'height': f'its top {dy:.0f} mm over the floor'}), Location(), (0, 120, 0), 'TRACK')
    # ── the 2 legs, each on 2 blocks on its rail ──────────────────────────────────────────────────────────────────
    leg = bx(-55, 55, Lv['blkTop'], Lv['blkTop'] + 25, -470, 470).union(bx(-15, 15, Lv['blkTop'] + 25, dy - 40, -450, 450))
    bs = [(sx * bw45 * 0.36, zb + sz * bl45 * 0.26) for zb in (-400.0, 400.0) for sx in (-1, 1) for sz in (-1, 1)]
    for (x, z) in bs:
        leg = leg.cut(cyl_y(std.HOLE[12] / 2, Lv['blkTop'] - 1, Lv['blkTop'] + 26, x=x, z=z))
    legpd = mk(m, 'TB-TLG', 'Carriage leg, welded steel', leg, 'steel_yellow', 'structure', 'welded plate 25 and 30 mm', f'110 x {dy - 40 - Lv["blkTop"]:.0f} x 940',
               'S355', 'Comes up from its rail through its slot in the covers and carries the deck.', {})
    blk = std.rail_block(45)
    for sx in (-1, 1):
        m.place(car, legpd, loc(sx * GAUGE, 0, 0), (sx * 100, -60, 0), 'TRACK')
        for zb in (-400.0, 400.0):
            m.place(car, blk, loc(sx * GAUGE, Lv['bed'], zb), (sx * 100, -160, 0), 'TRACK')
        for (x, z) in bs:
            m.place(car, std.shcs(12, 40, '12.9', 'Fastens a carriage leg to its block.'),
                    std.orient((sx * GAUGE + x, Lv['blkTop'] + 25, z), (0, -1, 0)), (sx * 100, 20, 0), 'TRACK')
        for z in LEG_SCREWS:
            m.place(car, std.shcs(16, 60, '12.9', 'Fastens the deck to a leg.'), std.orient((sx * GAUGE, dy, z), (0, -1, 0)), (sx * 100, 200, 0), 'TRACK')
    # ── the drive, on the leg toward the car: a bracket, a right-angle gearbox, its pinion on the rack, a servo motor ───
    px = GAUGE - 50 - 35 + 4 - 40                       # the pinion's axis: the rack's pitch line (its tips less a module), less 40
    brk = bx(px - 65, GAUGE - 15, -130, -115, -90, 90).union(bx(GAUGE - 35, GAUGE - 15, -199, -115, -90, 90))
    m.place(car, mk(m, 'TB-TDB', 'Track drive bracket, welded steel', brk, 'steel_yellow', 'structure', 'welded plate 15 and 20 mm', '186 x 85 x 180',
                    'S355', 'Hangs the track\'s gearbox from the leg, under the cover.', {}), Location(), (-60, -40, 0), 'TRACK')
    gb = bx(px - 65, px + 65, -262, -130, -65, 65).union(cyl_y(16, FL + 34 - 26 + 4, -262, x=px)).cut(cyl_z(42, 5, 66, x=px, y=-196))
    m.place(car, gearbox(m, 'TB-TDG', 'Right-angle planetary gearbox 8:1', gb, 8, 'Turns the motor\'s speed down and its axis to the pinion\'s.',
                         14.0), Location(), (-60, -100, 0), 'TRACK')
    m.place(car, pinion(m, 'TB-PINT', 4, 20, 40, 32, 'y', 'Rolls along the track\'s rack and moves the carriage.'), loc(px, FL + 34, 0), (-60, -160, 0), 'TRACK')
    m.place(car, servo_motor(m, 'TB-TDM', 130, 200, 3.0, 'Drives the carriage along its track. The arm\'s controller runs it as its 7th axis.',
                             brake=True, mass=14.0), loc(px, -196, 65, rx=-90), (-60, -40, 120), 'TRACK')
    # ── the chain post through the centre slot, the chain's moving end, the junction box on the deck ───────────────
    post = bx(-25, 25, -COVER_T - 4, dy - 40, pzc - 90, pzc + 90).cut(bx(-21, 21, -COVER_T - 5, dy - 39, pzc - 86, pzc + 86))
    m.place(car, mk(m, 'TB-TCP', 'Chain post, stainless tube', post, 'ss304', 'structure', 'welded tube 50 x 180 x 4', f'50 x 180 x {dy - 40 + COVER_T + 4:.0f}',
                    '1.4301', 'Comes down from the deck through the centre slot. It pulls the chain\'s moving end along, and the lines '
                    'rise inside it to the deck.', {}), Location(), (0, 60, 0), 'TRACK')
    me = mk(m, 'TB-TCM', 'Chain end bracket, moving', bx(-ch['ba'] / 2, ch['ba'] / 2, Lv['yUp'] - ch['ha'] / 2, -COVER_T - 4, 0, 12), 'ss304',
            'structure', 'bent plate', f'{ch["ba"]:g} x {ch["ha"] + 20:g}', '1.4301', 'Joins the chain\'s moving end to the chain post.', {})
    m.place(car, me, loc(0, 0, pzc - (12 if zs < 0 else 0)), (0, -40, 0), 'TRACK')
    jb = bx(-110, 110, dy, dy + 170, pzc - 100, pzc + 100).edges('|Y').fillet(6)
    m.place(car, mk(m, 'TB-TJB', 'Carriage junction box, IP65', jb, 'steel_paint', 'electrical', 'EN 62208', '220 x 170 x 200', 'IP65',
                    'Stands on the deck over the chain post. The arm\'s 2 cables plug into the arm\'s base here, and the track motor\'s '
                    'cable and the head drive box\'s 2 lines pass through it.', {}, 'buy', mass_override=6.0), Location(), (0, 160, -80), 'CONTROL')
    link = std.chain_link(ch['ba'], ch['ha'], ch['pitch'], inside=(ch['bi'], ch['hi']))
    stroke = max(abs(K['travelFrom']), abs(K['travelTo'])) * M
    n_ch = math.ceil((stroke + math.pi * CHAIN_R + 100) / ch['pitch'])
    w0 = -ch['bi'] / 2 + (ch['bi'] - Lv['fill']) / 2
    contents = []
    for (stem, name, d) in CHAIN_LINES:
        slot = d + max(0.1 * d, 1.0)
        contents.append({'id': f'TB-{stem}{side}', 'name': name, 'd': d, 'v': 0.0, 'w': w0 + slot / 2, 'mat': 'cable', 'category': 'electrical'})
        w0 += slot
    m.flex(FlexDef(f'TB-TCN{side}', f'Track cable chain, inside {ch["bi"]:g} x {ch["hi"]:g}, R {CHAIN_R:g}', 'chain',
                   Anchor(out, (CX, Lv['yLo'], ZA), (0, 0, zs)), Anchor(car, (0, Lv['yUp'], pzc), (0, 0, -zs)), ch['ha'] / 2, 'TRACK',
                   'Brings the arm\'s cables, the track motor\'s cable and the head drive box\'s lines to the moving carriage. It lies in '
                   'the pit\'s trench, and its bend rolls along at half the carriage\'s speed.', mat='pa66', category='electrical',
                   pitch=ch['pitch'], bend_r=CHAIN_R, links=n_ch, up=(0, 1, 0), w=ch['ba'], h=ch['ha'], link_part=link, kg_per_m=3.2,
                   contents=contents, wi=ch['bi'], hi=ch['hi'], lead_a=12.0, lead_b=12.0,
                   spec={'carries': ', '.join(f'{n} ({d:g} mm)' for (_, n, d) in CHAIN_LINES),
                         'fill': f'{Lv["fill"]:.1f} of its {ch["bi"]:g} mm inside width',
                         'travel': f'{2 * stroke / 1000:.1f} m, fed at its middle', 'guide': 'the upper run is carried on 2 ledges behind the fixed end; its support ahead of it is the chain maker\'s long-travel design: to confirm'}))
    return car


ARM_BOLTS = [(x, z) for x in (-285.0, 0.0, 285.0) for z in (-285.0, 0.0, 285.0) if x or z]
LEG_SCREWS = (-400.0, -200.0, 0.0, 200.0, 400.0)


# ═══════════════════════════════════════════════════════════════════════════════ THE ARM ═══
def build_arm(m: Model, car: Node, side: str, T: dict, C: dict) -> None:
    """The arm on its carriage, drawn as its links' envelopes, and the head under its flange. The joints follow
    src/lib/ottoTire/tireArm.ts (armFK): J1 about +y; J2, J3 and J5 about -z; J4 and J6 about +x."""
    A, K, H = C['arm'], C['track'], T['head']
    dy = K['deckY'] * M
    lim = A['limits']
    stow = C['stowed']
    arm_fn = 'A link of the bought arm, drawn as its envelope.'

    def link(pid, name, shape, mat, kg, extra=None):
        return mk(m, pid, name, shape, mat, 'drive', 'catalogue part (6-axis industrial arm)', '', 'IP65 (wrist IP67)',
                  arm_fn, {'class size': 'ASSUMPTION', **(extra or {})}, 'buy', mass_override=kg)

    def joint(n, axis):
        return {'name': f'TB_J{n}_{side}', 'axis': axis, 'limits': list(lim[n - 1]), 'kind': 'revolute', 'stowed': stow[f'TB_J{n}_{side}']}
    # the base, fixed on the deck
    base = bx(-320, 320, dy, dy + 30, -320, 320).union(cyl_y(255, dy + 30, dy + 210))
    for (x, z) in ARM_BOLTS:
        base = base.cut(cyl_y(std.HOLE[20] / 2, dy - 1, dy + 31, x=x, z=z))
    m.place(car, link('TB-AB0', 'Robot arm base', base, 'a356', 250.0,
                      {'arm': f'{A["payloadKg"]} kg payload, 2.65 m reach, 6 axes, hollow wrist; {A["massKg"]} kg in all',
                       'repeatability': '+/- 0.05 mm (class)'}), Location(), (0, 60, 0), 'ARM')
    for (x, z) in ARM_BOLTS:
        m.place(car, std.hex_bolt(20, 60, '10.9', 'Fastens the arm\'s base plate to the carriage deck.'), std.orient((x, dy + 30, z), (0, -1, 0)), (0, 160, 0), 'ARM')
    j1 = car.child(f'J1{side}', loc(0, dy, 0), sub='ARM', joint=joint(1, [0, 1, 0]))
    l1 = (cyl_y(255, 210, 420).union(bx(-250, 420, 420, 470, -250, 250)).union(bx(120, 520, 470, 670, -330, -140))
          .union(cyl_z(210, -330, -140, x=A['a1'] * M, y=A['d1'] * M)).union(bx(-250, -90, 470, 720, 40, 250)))
    m.place(j1, link('TB-AL1', 'Robot arm turning column and shoulder', l1, 'a356', 300.0), Location(), (0, 120, 0), 'ARM')
    j2 = j1.child(f'J2{side}', loc(A['a1'] * M, A['d1'] * M, 0), sub='ARM', joint=joint(2, [0, 0, -1]))
    a2 = A['a2'] * M
    l2 = cyl_z(190, -140, 120).union(bx(-130, 130, 0, a2, -140, 120)).union(cyl_z(170, -140, 120, y=a2))
    m.place(j2, link('TB-AL2', 'Robot arm upper arm', l2, 'a356', 220.0), Location(), (0, 0, 120), 'ARM')
    j3 = j2.child(f'J3{side}', loc(0, a2, 0), sub='ARM', joint=joint(3, [0, 0, -1]))
    a3 = A['a3'] * M
    l3 = cyl_z(175, 120, 330).union(bx(-450, 300, a3 - 140, a3 + 140, 120, 330)).union(bx(250, 520, a3 - 130, a3 + 130, -130, 330))
    m.place(j3, link('TB-AL3', 'Robot arm elbow and forearm housing', l3, 'a356', 170.0), Location(), (0, 80, 160), 'ARM')
    # the head drive box, on the forearm housing's top
    hdb = bx(-430, 250, a3 + 140, a3 + 290, 140, 310).edges('|X').fillet(6)
    m.place(j3, mk(m, 'TB-HDB', 'Head drive box, IP65', hdb, 'steel_paint', 'electrical', 'EN 62208', '680 x 150 x 170', 'IP65',
                   'Rides on the arm\'s forearm. It holds the 5 nutrunner drives and the supplies and bus coupler for the head\'s small '
                   'motors, its cameras and its sensors.',
                   {'contents': '5 nutrunner drives (250 N m class), 48 V and 24 V supplies, EtherCAT coupler with safety I/O',
                    'load': '24 kg, of the 50 kg the arm\'s class allows on its forearm (ASSUMPTION)'}, 'buy', mass_override=24.0),
            Location(), (0, 200, 160), 'HEADDRV')
    j4 = j3.child(f'J4{side}', loc(0, a3, 0), sub='ARM', joint=joint(4, [1, 0, 0]))
    d4 = A['d4'] * M
    l4 = cyl_x(110, 520, d4 - 130).union(bx(d4 - 280, d4 - 130, -110, 110, -150, 150))
    for sz in (-1, 1):
        zz0, zz1 = (95, 150) if sz > 0 else (-150, -95)
        l4 = l4.union(bx(d4 - 280, d4, -110, 110, zz0, zz1)).union(cyl_z(110, zz0, zz1, x=d4))
    m.place(j4, link('TB-AL4', 'Robot arm forearm and wrist fork', l4, 'a356', 90.0), Location(), (160, 0, 0), 'ARM')
    j5 = j4.child(f'J5{side}', loc(d4, 0, 0), sub='ARM', joint=joint(5, [0, 0, -1]))
    l5 = cyl_z(105, -95, 95).union(cyl_x(95, 0, 150)).cut(cyl_x(28, 20, 151))
    m.place(j5, link('TB-AL5', 'Robot arm wrist', l5, 'a356_dark', 40.0), Location(), (200, 0, 0), 'ARM')
    j6 = j5.child(f'J6{side}', Location(), sub='ARM', joint=joint(6, [1, 0, 0]))
    d6 = A['d6'] * M
    l6 = cyl_x(80, 150, d6, ri=28)
    m.place(j6, link('TB-AL6', 'Robot arm flange, hollow', l6, 'a356_dark', 20.0, {'bore': '56 mm: the head\'s cables come out through it',
                                                                                'pattern': 'ISO 9409-1-160-11-M12 (class)'}),
            Location(), (240, 0, 0), 'ARM')
    # ── the head, hung level under the flange: its frame is v1's (x toward the wheel, y up), the flange's face `up` above
    # its axis and `back` behind its front ─────────────────────────────────────────────────────────────────────
    G = C['hang']
    hd = j6.child(f'Head{side}', loc(d6 + G['up'] * M, G['back'] * M, 0, rz=90), sub='HEAD')
    _hanger(m, hd, side, C)
    tb._head_body(m, hd, side, H, top_holes=tuple((x, 133.0) for x in HANG_X))
    tb._cluster(m, hd, side, H, sealed=False)
    tb._cover(m, hd, side, H)
    tb._grip(m, hd, side, H)


HANG_X = (-270.0, -225.0, -175.0, -130.0)          # the hanger's foot screws along the head (x); 2 rows at z = +/-133


def _hanger(m: Model, hd: Node, side: str, C: dict) -> None:
    """The hanger on the head's top, the force sensor between it and the flange, the top finger, the pressure sensor
    reader and the head's cable from the flange's bore to its junction box. Head frame."""
    G, F = C['hang'], C['finger']
    HS = tb.HS
    fx = -G['back'] * M                                # the flange's axis along the head
    top = G['up'] * M - G['sensorT'] * M               # the hanger's top face
    hg = (bx(fx - 90, fx + 90, HS, HS + 20, -160, 160).union(bx(fx - 90, fx + 90, top - 20, top, -105, 105))
          .union(bx(fx - 90, fx + 90, HS + 20, top - 20, 85, 105)).union(bx(fx - 90, fx + 90, HS + 20, top - 20, -105, -85)))
    hg = hg.cut(cyl_y(50, top - 21, top + 1, x=fx))
    for x in HANG_X:
        for z in (-133.0, 133.0):
            hg = hg.cut(cyl_y(std.HOLE[10] / 2, HS - 1, HS + 21, x=x, z=z))
    ring_a = [(fx + 72 * math.cos(math.radians(a)), 72 * math.sin(math.radians(a))) for a in range(0, 360, 60)]
    for (x, z) in ring_a:
        hg = hg.cut(cyl_y(std.HOLE[10] / 2, top - 21, top + 1, x=x, z=z))
    m.place(hd, mk(m, 'TB-HNG', 'Head hanger, welded steel', hg, 'steel_yellow', 'structure', 'welded plate 20 mm', f'180 x {top - HS:.0f} x 320',
                   'S355', 'Hangs the head under the force sensor. Its foot bolts to the housing\'s top with 8 screws, and the head\'s '
                   'cable comes down through its top plate.', {}), Location(), (0, 80, 0), 'HANG')
    for x in HANG_X:
        for z in (-133.0, 133.0):
            m.place(hd, std.shcs(10, 30, '10.9', 'Fastens the hanger\'s foot to the head\'s top.'), std.orient((x, HS + 20, z), (0, -1, 0)), (0, 140, 0), 'HANG')
    fs = cyl_y(95, top, top + G['sensorT'] * M, x=fx, ri=30)
    m.place(hd, mk(m, 'TB-FTS', 'Force and torque sensor, 6 axes, hollow, IP65', fs, 'al6061_blk', 'sensor', 'catalogue part', 'D 190 x 45, bore 60', 'IP65',
                   'Measures the 3 forces and 3 moments between the arm and the head. The arm uses it to seat a wheel on its hub '
                   'gently, and the cell weighs each wheel with it.',
                   {'range': '5 kN and 500 N m (class)', 'class size': 'ASSUMPTION'}, 'buy', mass_override=3.2), Location(), (0, 160, 0), 'HANG')
    for (x, z) in ring_a:
        m.place(hd, std.shcs(10, 30, '12.9', 'Fastens the hanger to the force sensor, from below.'), std.orient((x, top - 20, z), (0, 1, 0)), (0, 40, 0), 'HANG')
    for a in range(30, 360, 60):
        x, z = fx + 40 * math.cos(math.radians(a)), 40 * math.sin(math.radians(a))
        m.place(hd, std.shcs(10, 60, '12.9', 'Fastens the force sensor to the arm\'s flange, through the sensor.'),
                std.orient((x, top, z), (0, 1, 0)), (0, 20, 0), 'HANG')
    # the pressure sensor reader on the hanger's side
    m.place(hd, mk(m, 'TB-TPR', 'Tyre pressure sensor reader, IP67', bx(fx - 60, fx + 60, HS + 45, HS + 115, 105, 125), 'pa66', 'sensor',
                   'catalogue part', '120 x 70 x 20', 'IP67', 'Reads the identity of the pressure sensor in the wheel the head holds. The '
                   'cell checks it against the wheel it expects, and tells the car which wheel is now at which corner.',
                   {'bands': '315 MHz and 433 MHz, with a 125 kHz wake signal (class)'}, 'buy', mass_override=0.3), Location(), (0, 0, 80), 'FINGER')
    # ── the top finger: an electric slide on the hanger's front, its rod, its bar and its pad over the tyre ─────────
    body = bx(fx + 90, fx + 150, HS + 60, top, -45, 45).cut(cyl_y(10, HS + 59, top + 1, x=fx + 120))
    m.place(hd, mk(m, 'TB-FGA', 'Finger slide, electric, 100 mm stroke, 24 V, with brake', body, 'al6061', 'drive', 'catalogue part', '60 x 115 x 90',
                   'IP54', 'Moves the top finger down onto the tyre and holds it there. Its force limit sets the hold.',
                   {'force': '600 N (class)', 'class size': 'ASSUMPTION'}, 'buy', mass_override=1.4), Location(), (60, 0, 0), 'FINGER')
    gr = cyl_y(30, top, top + 25, x=fx, ri=16)
    m.place(hd, mk(m, 'TB-HLG', 'Cable grommet in the force sensor\'s bore, split', gr, 'rubber', 'electrical', 'catalogue part', 'D 60 x 25, bore 32', 'EPDM',
                   'Holds the head\'s cable in the middle of the force sensor\'s bore, so the cable does not rub the sensor.', {}, 'buy'),
            Location(), (0, 200, 0), 'HANG')
    for z in (-30.0, 30.0):
        m.place(hd, std.shcs(6, 20, '12.9', 'Fastens the finger slide to the hanger.'), std.orient((fx + 150, top - 10, z), (-1, 0, 0)), (120, 0, 0), 'FINGER')
    fg = hd.child(f'Finger{side}', Location(), sub='FINGER',
                  joint={'name': f'TB_FING_{side}', 'axis': [0, 1, 0], 'limits': [F['to'], F['from']], 'kind': 'prismatic', 'stowed': F['from']})
    x0 = tb_face(C)                                    # the wheel's outer face along the head
    fin = (bx(fx + 108, x0 + 20 + F['padL'] * M, 20, 50, -30, 30).union(cyl_y(10, -90, 20, x=fx + 120)))
    m.place(fg, mk(m, 'TB-FGB', 'Finger bar with its rod, steel', fin, 'steel_yellow', 'structure', 'welded bar 60 x 30 and ground rod 20', '30 x 60',
                   'S355', 'Reaches from the slide forward over the tyre and carries the pad.', {}), Location(), (0, 120, 0), 'FINGER')
    pad = bx(x0 + 20, x0 + 20 + F['padL'] * M, 0, 20, -F['padHalfW'] * M, F['padHalfW'] * M)
    m.place(fg, mk(m, 'TB-FGP', 'Finger pad, polyurethane', pad, 'pu', 'structure', 'cast pad on a steel plate',
                   f'{F["padL"] * 1000:.0f} x {2 * F["padHalfW"] * 1000:.0f} x 20', '90 Shore A', 'Presses on the tread at the tyre\'s top. It '
                   'does not mark the tyre.', {}, 'buy'), Location(), (0, 60, 0), 'FINGER')
    # ── the head's cable: from the flange's bore down through the hanger and round to the head's junction box ──────
    pts = [(fx, top, 0.0), (fx, HS + 83, 0.0), (-355.0, HS + 83, 0.0), (-355.0, HS + 83, HS + 30), (-355.0, HS - 5, HS + 30)]
    pd = std.swept(f'TB-HLN{side}', 'Head cable, 8 cables in a braided sleeve, 32 mm', pts, 16.0, 'cable', 'electrical', 0.0,
                   'Carries the 5 nutrunner cables, the head\'s bus and its 2 camera cables from the arm\'s hollow wrist to the head\'s '
                   'junction box.', {'bend': 'R 75', 'sleeve': 'braided PET, 32 mm'}, 'catalogue parts', 'D 32', 'buy', bend=75.0)
    m.place(hd, m.part(pd), Location(), (-60, 60, 60), 'HEAD')


def tb_face(C: dict) -> float:
    """The wheel's outer face along the head (head frame x, mm): v1's socket tip and the face ahead of it."""
    return 180.0


# ═════════════════════════════════════════════════════════════════════════════ THE WHEEL WALL ═══
UPR_Z = (-3220.0, -2300.0, -1380.0, -460.0, 460.0, 1380.0, 2300.0, 3220.0)    # the uprights, between the cells
REF_WHEEL = (335.0, 235.0)       # the wheel drawn for context in the upper tier: its radius and width (a 235/45 R18)
ROLL_DY = 24.7                   # the rollers' axis over the cradle frame's top


def build_wall(m: Model, out: Node, side: str, C: dict) -> None:
    """One side's wheel wall, in its OUT frame: 8 uprights with their upper tier beams, 2 back rails behind each cell,
    and in each cell a cradle frame, 2 free rollers and a wheel sensor."""
    W = C['wall']
    x0, x1 = W['frameX0'] * M, W['frameX1'] * M
    fx = W['faceX'] * M
    f0 = fx - 60.0                                      # the cradles' front edge
    top = W['top'] * M
    y1 = W['tierBottom'][1] * M - 60.0                  # the upper tier's frames' underside: the beams' tops
    zs = 1 if side == 'W' else -1
    # ── the upright: a base plate, a tube, and the beam that carries the upper tier's cradles ──────────────────────
    up = (bx(x0 - 80, x1, 0, 12, -70, 70).union(bx(x0, x1, 12, top, -40, 40).cut(bx(x0 + 4, x1 - 4, 12, top - 4, -36, 36)))
          .union(bx(f0, x0, y1 - 60, y1, -30, 30)))
    for z in (-45.0, 45.0):
        up = up.cut(cyl_y(std.HOLE[12] / 2, -1, 13, x=x0 - 50, z=z))
    for x in (f0 + 20, x0 - 20):
        for z in (-15.0, 15.0):
            up = up.cut(cyl_y(4.25, y1 - 22, y1 + 1, x=x, z=z))
    upd = mk(m, 'TB-WUP', 'Wall upright with its tier beam, welded steel', up, 'steel_yellow', 'structure', 'welded tube 80 x 80 x 4 and bar 60 x 60',
             f'{x1 - f0:.0f} x {top:.0f} x 140', 'S235, hot-dip galvanised', 'Stands between 2 cells against the bay\'s wall. Its beam carries '
             'the upper tier\'s cradles on each side of it.', {})
    for z in UPR_Z:
        m.place(out, upd, loc(0, 0, z), (60, 0, 0), 'WALL')
        for dz in (-45.0, 45.0):
            m.place(out, anchor_bolt(m, 12, 100), std.orient((x0 - 50, 12, z + dz), (0, -1, 0)), (60, 60, 0), 'WALL')
    # ── per cell: the cradle frame, 4 bearing blocks, 2 rollers, 2 back rails with rubbing strips, a sensor ─────────
    rails = lambda y: bx(f0, x0, y, y + 20, 130, 170).union(bx(f0, x0, y, y + 20, -170, -130))     # noqa: E731
    fr0 = rails(0).union(bx(f0, f0 + 40, 0, 20, -130, 130)).union(bx(x0 - 40, x0, 0, 20, -130, 130))
    anc = [(f0 + 20, 150.0), (f0 + 20, -150.0), (x0 - 20, 150.0), (x0 - 20, -150.0)]
    for (x, z) in anc:
        fr0 = fr0.cut(cyl_y(std.HOLE[12] / 2, -1, 21, x=x, z=z))
    f0pd = mk(m, 'TB-WF0', 'Cradle frame, floor tier, welded steel', fr0, 'steel_yellow', 'structure', 'welded flat bar 40 x 20',
              f'{x0 - f0:.0f} x 340 x 20', 'S235, hot-dip galvanised', 'Holds a floor cell\'s 2 rollers, 20 mm high where the head\'s '
              'rollers reach under the wheel.', {})
    fr1 = rails(0).union(bx(f0, f0 + 40, 0, 20, -460, 460)).union(bx(x0 - 40, x0, 0, 20, -460, 460))
    scr = [(x, z) for x in (f0 + 20, x0 - 20) for z in (-445.0, 445.0)]
    for (x, z) in scr:
        fr1 = fr1.cut(cyl_y(std.HOLE[10] / 2, -1, 21, x=x, z=z))
    f1pd = mk(m, 'TB-WF1', 'Cradle frame, upper tier, welded steel', fr1, 'steel_yellow', 'structure', 'welded flat bar 40 x 20',
              f'{x0 - f0:.0f} x 920 x 20', 'S235, hot-dip galvanised', 'Holds an upper cell\'s 2 rollers. Its ends lie on the tier beams '
              'of the 2 uprights beside the cell.', {})
    blk = bx(-12.5, 12.5, 0, ROLL_DY + 22, -22, 22).cut(cyl_x(10, -13, 13, y=ROLL_DY))
    bpd = mk(m, 'TB-WRB', 'Cradle roller bearing block', blk, 'steel', 'structure', 'catalogue part', '25 x 44 x 47', 'sealed ball bearing',
             'Carries a cradle roller\'s shaft.', {}, 'buy')
    rol = cyl_x(40, f0 + 40, x0 - 40, y=ROLL_DY).union(cyl_x(10, f0 + 15, x0 - 15, y=ROLL_DY))
    rpd = mk(m, 'TB-WRL', 'Cradle roller, polyurethane on steel', rol, 'pu', 'structure', 'catalogue part', f'D 80 x {x0 - f0 - 80:.0f}',
             '90 Shore A', 'Carries the tyre. It turns freely, so the head\'s rollers can turn the wheel to line up its bolt holes.', {}, 'buy')
    brl = mk(m, 'TB-WBR', 'Wall back rail, steel tube', bx(x0, x0 + 60, 0, 60, -420, 420), 'steel_yellow', 'structure', 'tube 60 x 60 x 4', '60 x 60 x 840',
             'S235, hot-dip galvanised', 'Joins 2 uprights behind a cell. It carries the cell\'s rubbing strips, its sensor and the wall\'s cables.', {})
    rub = mk(m, 'TB-WRU', 'Rubbing strip, rubber', bx(x0 - 4, x0, 5, 55, -22, 22), 'rubber', 'structure', 'catalogue part', '50 x 44 x 4', 'NBR 70 Shore A',
             'The widest tyre\'s back leans on it. It does not mark the tyre.', {}, 'buy')
    sen = mk(m, 'TB-WSN', 'Wheel sensor, diffuse photoelectric, IO-Link, IP67', bx(x0 + 10, x0 + 50, 60, 100, -20, 20), 'pa66', 'sensor',
             'IEC 60947-5-2', '40 x 40 x 40', 'IP67', 'Sees a wheel in its cell. The cell knows which cells are full before an arm moves.',
             {}, 'buy', mass_override=0.1)
    R, Wd = REF_WHEEL
    wh = cyl_x(R, fx, fx + Wd).cut(cyl_x(R - 105, fx - 1, fx + 40)).cut(cyl_x(R - 105, fx + Wd - 40, fx + Wd + 1))
    whd = mk(m, 'TB-WHL', 'A wheel in its cell (for context)', wh, 'rubber', 'structure', 'a 235/45 R18 wheel', f'D {2 * R:.0f} x {Wd:.0f}', '',
             'A new wheel waiting in the upper tier, drawn to show how a wheel stands in a cell. It is not a part of the cell.', {}, reference=True)
    for tier in (0, 1):
        yb = 0.0 if tier == 0 else y1                    # the frame's underside
        for c in range(W['cols']):
            zc = zs * (c - (W['cols'] - 1) / 2) * W['pitch'] * M
            cell = out.child(f'Cell{side}{tier}{c}', loc(0, yb, zc), sub='WALL')
            if tier == 0:
                m.place(cell, f0pd, Location(), (-40, 0, 0), 'WALL')
                for (x, z) in anc:
                    m.place(cell, anchor_bolt(m, 12, 100), std.orient((x, 20, z), (0, -1, 0)), (-40, 60, 0), 'WALL')
            else:
                m.place(cell, f1pd, Location(), (-40, 0, 0), 'WALL')
                for (x, z) in scr:
                    m.place(cell, std.shcs(10, 30, '10.9', 'Fastens an upper cradle frame to a tier beam.'), std.orient((x, 20, z), (0, -1, 0)),
                            (-40, 60, 0), 'WALL')
            for zr in (60.0, -60.0):
                for xb in (f0 + 27.5, x0 - 27.5):
                    m.place(cell, bpd, loc(xb, 20, zr), (-40, 40, 0), 'WALL')
                m.place(cell, rpd, loc(0, 20, zr), (-40, 80, 0), 'WALL')
            yr = 320.0 if tier == 0 else 300.0           # the back rail, behind the wheel's lower half (over the frame's underside)
            m.place(cell, brl, loc(0, yr, 0), (60, 0, 0), 'WALL')
            for zz in (-180.0, 180.0):
                m.place(cell, rub, loc(0, yr, zz), (40, 0, 0), 'WALL')
            m.place(cell, sen, loc(0, yr, 0), (80, 40, 0), 'WALL')
            if tier == 1 and c != W['parkCol']:
                yc = 20 + ROLL_DY + math.sqrt((R + 40) ** 2 - 60 ** 2)
                it = m.place(cell, whd, loc(0, yc, 0), (-200, 0, 0), 'WALL')
                it.yard_hidden = True
    # ── 2 IO-Link masters on the uprights' fronts, over the upper tier's wheels' middles ───────────────────────────
    iol = mk(m, 'TB-WIO', 'IO-Link master, 8 ports, IP67, EtherCAT', bx(x0 - 40, x0, 1500, 1660, -40, 40).edges('|X').fillet(4), 'pa66', 'electrical',
             'IEC 61131-9', '40 x 160 x 80', 'IP67', 'Reads 8 of its side\'s wheel and cover sensors and talks to the bay cabinet on EtherCAT.',
             {}, 'buy', mass_override=0.4)
    for z in (zs * 3220.0, -zs * 460.0, zs * 1380.0):
        m.place(out, iol, loc(0, 0, z), (-40, 0, 0), 'WALL')


# ═════════════════════════════════════════════════════════════════════════════ THE TOOL STATION ═══
def build_tools(m: Model, out: Node, side: str, T: dict, C: dict) -> None:
    """One side's tool station, in its OUT frame at the station's middle: the socket post with its 3 rings and its reject
    tray, and a cover nest each side of it."""
    S = C['tools']
    zs = 1 if side == 'W' else -1
    node = out.child(f'Tools{side}', loc(0, 0, zs * S['z'] * M), sub='TOOLS')
    fx = S['faceX'] * M
    r = S['pcd'] * M / 2
    ptop = max(S['ringY']) * M + 130
    PZ = (120.0, 220.0)                                 # the post stands beside the rings (z): clear of the head's top finger
    base = bx(fx + 20, fx + 240, 0, 20, -150, 270)
    anc = [(fx + 50, -120.0), (fx + 50, 240.0), (fx + 210, -120.0), (fx + 210, 240.0)]
    for (x, z) in anc:
        base = base.cut(cyl_y(std.HOLE[12] / 2, -1, 21, x=x, z=z))
    post = bx(fx + 80, fx + 180, 20, ptop, PZ[0], PZ[1]).cut(bx(fx + 84, fx + 176, 20, ptop - 4, PZ[0] + 4, PZ[1] - 4))
    plate_screws = ((-70.0, 145.0), (-70.0, 195.0), (70.0, 145.0), (70.0, 195.0))
    st = base.union(post)
    m.place(node, mk(m, 'TB-TSK', 'Socket post, welded steel', st, 'steel_yellow', 'structure', 'welded plate and tube 100 x 100 x 4',
                     f'220 x 420 x {ptop:.0f}', 'S235, painted', 'Holds the 3 rings and the reject tray where the head reaches them. It stands '
                     'beside the rings, so nothing is behind or over a ring where the head\'s top finger reaches.', {}),
            Location(), (60, 0, 0), 'TOOLS')
    for (x, z) in anc:
        m.place(node, anchor_bolt(m, 12, 100), std.orient((x, 20, z), (0, -1, 0)), (60, 60, 0), 'TOOLS')
    pl = bx(fx + 60, fx + 80, -90, 90, -90, PZ[1])
    for (dy, dz) in plate_screws:
        pl = pl.cut(cyl_x(std.HOLE[8] / 2, fx + 59, fx + 81, y=dy, z=dz))
    ppd = mk(m, 'TB-TRP', 'Ring plate', pl, 'steel_yellow', 'structure', 'cut plate', '180 x 310 x 20', 'S235',
             'Carries 5 holders on the head\'s pitch circle, each at a spindle\'s angle. It reaches sideways from the post.', {})
    for ri, yr in enumerate(S['ringY']):
        y = yr * M
        m.place(node, ppd, loc(0, y, 0), (60, 0, 0), 'TOOLS')
        for (dy, dz) in plate_screws:
            m.place(node, std.shcs(8, 16, '10.9', 'Fastens a ring plate to the socket post (a blind rivet nut in the post\'s wall).'),
                    std.orient((fx + 60, y + dy, dz), (1, 0, 0)), (20, 0, 0), 'TOOLS')
        for k in range(5):
            a = math.radians(72 * k)
            at = loc(0, y + r * math.cos(a), r * math.sin(a))
            if ri < 2:
                af = 17 if ri else 21
                hl = cyl_x(19, fx, fx + 60, ri=13.0 if ri else 15.0)
                m.place(node, mk(m, f'TB-THL{af}', f'Socket holder for a {af} mm socket, spring detent', hl, 'pom', 'structure', 'machined',
                                 'D 38 x 60', 'POM-C, steel detent', 'Holds a socket by its nose. Its detent keeps the socket when the head '
                                 'pulls back, and lets it go when the head\'s extension locks into it and pulls.', {}), at, (40, 0, 0), 'TOOLS')
            if ri == 1:
                tip = fx + S['engage'] * M
                sk = (cyl_x(13, tip - 105, tip).cut(cq.Workplane('YZ', origin=(tip - 25, 0, 0)).polygon(6, 17 / math.cos(math.pi / 6)).extrude(26))
                      .cut(cyl_x(9, tip - 70, tip - 24)).cut(bx(tip - 106, tip - 93, -6.4, 6.4, -6.4, 6.4)))
                m.place(node, mk(m, 'TB-TSO17', 'Wheel bolt socket 17 mm, deep, magnetic', sk, 'fast_blk', 'drive', 'DIN 3129 (deep impact socket)',
                                 '17 mm hex, 1/2 in drive, 105 long', 'CrMo, impact rated', 'The head\'s second set, for a car with 17 mm wheel '
                                 'bolts. A magnet ring at its bottom holds the bolt.', {'magnet': 'NdFeB ring'}, 'buy'), at, (80, 0, 0), 'TOOLS')
            if ri == 2:
                tip = fx + S['engage'] * M                 # a socket's tip stops on the sensor's face; its hex takes the stub
                # the stub is a round pilot of the hex's width across flats less 0.4 mm with 6 driving flats in the socket:
                # drawn round, so it fits a socket at any turn of its spindle
                tq = cyl_x(19, tip, fx + 60).union(cyl_x((S['hexOnHead'] - 0.4) / 2, tip - 18, tip))
                m.place(node, mk(m, 'TB-TQS', 'Torque check stub: a 21 mm hex on a torque sensor, 300 N m', tq, 'ss304', 'sensor',
                                 'catalogue part (static torque sensor), ISO 6789-2 traceable', 'D 38 x 30, hex 21 x 18', 'IP65',
                                 'A spindle tightens against it once a day. The cell compares the torque the spindle reports with the torque '
                                 'this sensor measures, and stops using a spindle that is out.',
                                 {'accuracy': '0.5 % of reading (class)', 'class size': 'ASSUMPTION', 'drawn': 'its hex as a round of its width across flats'},
                                 'buy', mass_override=0.6), at, (40, 0, 0), 'TOOLS')
    yc_ = S['ringY'][2] * M
    amp = bx(fx + 100, fx + 160, yc_ - 80, yc_ + 80, PZ[1], PZ[1] + 40).edges('|Z').fillet(4)
    m.place(node, mk(m, 'TB-TQA', 'Torque check amplifier, 5 channels, EtherCAT, IP67', amp, 'pa66', 'electrical', 'catalogue part', '60 x 160 x 40', 'IP67',
                     'Reads the 5 torque sensors and talks to the bay cabinet on EtherCAT.', {}, 'buy', mass_override=0.5), Location(), (0, 0, 100), 'TOOLS')
    tray = bx(fx - 100, fx + 80, 20, 90, -90, 90).cut(bx(fx - 97, fx + 77, 23, 91, -87, 87))
    m.place(node, mk(m, 'TB-TRJ', 'Reject tray, stainless', tray, 'ss304', 'structure', 'folded sheet 3 mm', '180 x 70 x 180', '1.4301',
                     'Takes a nut or bolt the head will not put back: one with a damaged thread or seat. It stands on the post\'s foot '
                     'under the rings, and a person empties it.', {}),
            Location(), (-40, -40, 0), 'TOOLS')
    # ── the 2 cover nests, each on its own stand ───────────────────────────────────────────────────────────────
    seat = S['seatY'] * M
    ns = (bx(fx + 100, fx + 280, 0, 12, -140, 140).union(bx(fx + 140, fx + 200, 12, seat + 560, -30, 30).cut(bx(fx + 144, fx + 196, 12, seat + 556, -26, 26)))
          .union(bx(fx + 120, fx + 140, seat - 60, seat + 560, -140, 140)))
    nanc = [(fx + 125, 115.0), (fx + 125, -115.0), (fx + 255, 115.0), (fx + 255, -115.0)]
    for (x, z) in nanc:
        ns = ns.cut(cyl_y(std.HOLE[12] / 2, -1, 13, x=x, z=z))
    nspd = mk(m, 'TB-NST', 'Cover nest stand, welded steel', ns, 'steel_yellow', 'structure', 'welded plate and tube 60 x 60 x 4', f'180 x 280 x {seat + 560:.0f}',
              'S235, painted', 'Stands beside the socket post and carries a cover nest\'s hooks, pads and sensor.', {})
    hk = bx(fx - 12, fx + 120, seat - 25, seat, -18, 18).union(bx(fx - 12, fx - 4, seat, seat + 12, -18, 18))
    hkpd = mk(m, 'TB-NSH', 'Cover nest hook, stainless, rubber lined', hk, 'ss304', 'structure', 'bent plate 8 mm', '36 x 37', '1.4301, NBR lining',
              'Takes the cover\'s rim. Its lip stops the cover sliding off.', {})
    padpd = mk(m, 'TB-NSR', 'Cover nest pad, rubber', bx(fx + 50, fx + 120, seat + 300, seat + 380, -25, 25), 'rubber', 'structure', 'catalogue part',
               '80 x 50', 'NBR 60 Shore A', 'The cover\'s back leans on it.', {}, 'buy')
    snpd = mk(m, 'TB-NSS', 'Cover sensor, inductive, IO-Link, IP67', bx(fx + 90, fx + 120, seat + 420, seat + 460, -20, 20), 'pa66', 'sensor',
              'IEC 60947-5-2', '30 x 40 x 40', 'IP67', 'Sees a cover in the nest, so the head never leaves one behind or puts a second on top of it.',
              {}, 'buy', mass_override=0.1)
    for dz in (-S['nestDz'] * M, S['nestDz'] * M):
        m.place(node, nspd, loc(0, 0, dz), (60, 0, 0), 'TOOLS')
        for (x, z) in nanc:
            m.place(node, anchor_bolt(m, 12, 100), std.orient((x, 12, dz + z), (0, -1, 0)), (60, 60, 0), 'TOOLS')
        for zz in (-100.0, 100.0):
            m.place(node, hkpd, loc(0, 0, dz + zz), (-60, -30, 0), 'TOOLS')
            m.place(node, padpd, loc(0, 0, dz + zz), (-60, 0, 0), 'TOOLS')
        m.place(node, snpd, loc(0, 0, dz), (-60, 0, 0), 'TOOLS')


# ═════════════════════════════════════════════════════════════════════════ STAGE 2's RECESS ═══
def build_turn_recess(m: Model, bay: Node, C: dict) -> list:
    """The turn stand's pan in the floor and its flush cover. Returns the slab's hole for it."""
    S = C['turnStand']
    zc, r, d = S['z'] * M, S['r'] * M, S['depth'] * M
    pan = (cyl_y(r, -d, 0, z=zc).cut(cyl_y(r - 6, -d + 6, 1, z=zc)).union(cyl_y(r - 6, -COVER_T - 8, -COVER_T, z=zc, ri=r - 50))
           .cut(cyl_z(25.5, zc + r - 60, zc + r + 1, y=TURN_DUCT_Y)))
    m.place(bay, mk(m, 'TB-TNP', 'Turn stand pan, welded steel', pan, 'steel_s355', 'structure', 'welded plate 6 mm', f'D {2 * r:.0f} x {d:.0f}',
                    'S235, hot-dip galvanised', 'Cast into the floor on the centre line. It keeps the place, the anchor ring and the conduit '
                    'for stage 2\'s turn stand.', {'stage 2': 'the turn stand bolts to its floor (docs/OTTO-TIRE-V2-DESIGN.md, 11.4)'}),
            Location(), (0, -300, 0), 'TURN')
    cov = cyl_y(r - 8, -COVER_T, 0, z=zc)
    m.place(bay, mk(m, 'TB-TNC', 'Turn stand recess cover, checker plate', cov, 'steel_s355', 'structure', 'checker plate 12 mm', f'D {2 * r - 16:.0f}',
                    'S235, galvanised, R11 slip', 'Closes the recess flush with the floor in stage 1. A person walks on it. No tyre crosses it.', {}),
            Location(), (0, 200, 0), 'TURN')
    return [cyl_y(r, -251, 1, z=zc)]


TURN_DUCT_Y = -200.0


# ═══════════════════════════════════════════════════════════════════════════ CONTROL AND POWER ═══
# THE CELL'S ELECTRICAL DESIGN. 480 V, 3 phase, 60 Hz arrives at the bay's cabinet as v1's does. From the cabinet: the
# lift's power unit beside it and the lift's 2 posts (as v1's), a feeder and a network line to each arm's controller
# cabinet east of the door, and the walls' and the safety devices' cables. From each arm's controller, 2 conduits under
# the slab reach its track's pit; a tray on the pit's floor and the cable chain in its trench carry the lines on to the
# carriage. Every line runs under the slab at its own level, so no 2 cross at one level:
#   -200  the turn stand's duct (in the slab)          -285  into each track's pit; the west wall, scanner and stop
#   -360  the bay cabinet to the arm controllers        -420  the east wall and scanner, into the pit's east wall
#   -560  the lift's 2 conduits (under the west pit)   -650  the lift's 2 oil pipes
PIT_X = (2760.0, 4060.0)
PIT_Z = 6000.0
PIT_D = -700.0
LV_A, LV_B, LV_D, LV_L, LV_P = -285.0, -360.0, -420.0, -560.0, -650.0
SCANNERS = [(3950.0, -6600.0, 0), (-4000.0, 6150.0, 180)]
ESTOP_POST = (3600.0, -6500.0)
RISER_Z = 6600.0
WALL_BOX = (4000.0, 3440.0)      # each wall's junction box on the floor (out frame x, bay z)


def build_control(m: Model, bay: Node, sides: dict, T: dict, C: dict) -> list:
    B = T['bay']
    north = B['north'] * M
    CB = C['cabinets']
    CAB, CAB_Y, HPU, HPU_TANK = tb.CAB, tb.CAB_Y, tb.HPU, tb.HPU_TANK
    holes = []
    cz0 = north - CB['bay']['d'] * M
    plinth = bx(CAB[0], CAB[1], 0, CAB_Y[0], cz0, north).cut(bx(CAB[0] + 10, CAB[1] - 10, -1, CAB_Y[0] - 10, cz0 + 10, north - 10))
    m.place(bay, mk(m, 'TB-CPL', 'Bay cabinet plinth, steel 100 mm', plinth, 'steel_paint', 'structure', 'catalogue part', '800 x 500 x 100',
                    'RAL 7022', 'Lifts the cabinet off the floor. The cables go down through it to the cable pit.', {}, 'buy'),
            Location(), (0, 0, 300), 'CONTROL')
    cab = bx(CAB[0], CAB[1], CAB_Y[0], CAB_Y[1], cz0, north).edges('|Y').fillet(6)
    m.place(bay, mk(m, 'TB-BCB', 'Bay control cabinet, steel, IP54, 800 x 2000 x 500', cab, 'steel_paint', 'electrical', 'UL 508A, EN 62208',
                    '800 x 2000 x 500', 'IP54 (NEMA 12), RAL 7035',
                    'Holds the bay\'s main switch, the motor starter for the lift\'s pump, the feeders to the 2 arm controllers and the 2 '
                    'head drive boxes, the 24 V and 48 V supplies, the safety controller, the cell controller and the vision computer.',
                    {'main switch': '100 A, lockable (NEC 670.4(B) disconnect)',
                     'contents': 'main switch, the pump\'s motor circuit protector and contactor, 2 arm controller feeders (30 A), 2 head '
                                 'drive box feeders (15 A), 24 V 20 A and 48 V 10 A supplies, safety controller (FSoE master), cell controller '
                                 '(EtherCAT master), vision computer, network switch with fibre ports, 1 kVA UPS',
                     'class size': 'ASSUMPTION'}, 'buy', mass_override=170.0), Location(), (0, 0, 400), 'CONTROL')
    bcn = cyl_y(50, CAB_Y[1], CAB_Y[1] + 20, x=3500.0, z=north - 250).union(cyl_y(45, CAB_Y[1] + 20, CAB_Y[1] + 220, x=3500.0, z=north - 250))
    m.place(bay, mk(m, 'TB-BCN', 'Status beacon, 4 colours, IP65', bcn, 'led', 'electrical', 'catalogue part', 'D 100 x 220', 'IP65',
                    'Green: home, the car may move. Amber: the lift or an arm moves. Red: stopped. Blue: a person is needed.', {}, 'buy',
                    mass_override=0.8), Location(), (0, 200, 0), 'SAFETY')
    hz0 = north - CB['hpu']['d'] * M
    tank = bx(HPU[0], HPU[1], 0, HPU_TANK, hz0, north).cut(bx(HPU[0] + 4, HPU[1] - 4, 4, HPU_TANK - 4, hz0 + 4, north - 4))
    m.place(bay, mk(m, 'TB-HPT', 'Lift power unit tank, 150 L, with its lid', tank, 'steel_paint', 'fluid', 'welded sheet 4 mm',
                    '460 x 750 x 440', 'RAL 5015, oil tight', 'Holds the oil for both rams (116 L) and a reserve.',
                    {'oil': 'HM 32 (ISO VG 32)', 'fittings': 'level and temperature switch, breather filter, return filter'}),
            Location(), (0, 0, 300), 'HYD')
    mx, mz = HPU[0] + 140, (hz0 + north) / 2
    mot = cyl_y(70, HPU_TANK, HPU_TANK + 40, x=mx, z=mz).union(cyl_y(115, HPU_TANK + 40, HPU_TANK + 390, x=mx, z=mz))
    m.place(bay, mk(m, 'TB-HPM', 'Lift pump motor, 5 hp (3.7 kW), 480 V, with its bell housing', mot, 'steel_paint', 'drive',
                    'NEMA MG 1, 184TC frame', 'D 230 x 390', 'TEFC, IP55', 'Drives the lift\'s gear pump in the tank: 139 L/min at the '
                    'rated load\'s 7 bar lifts both rams 1.85 m in 50 s.', {'full-load current': '7.6 A at 460 V (NEC Table 430.250)',
                                                                               'class size': 'ASSUMPTION'}, 'buy', mass_override=38.0),
            Location(), (0, 300, 300), 'HYD')
    mf = bx(HPU[1] - 170, HPU[1] - 20, HPU_TANK, HPU_TANK + 110, hz0 + 70, hz0 + 210)
    m.place(bay, mk(m, 'TB-HPV', 'Lift valve block, 2 circuits, with pressure sensors', mf, 'al6061', 'fluid', 'catalogue part', '150 x 110 x 140',
                    'IP65, 24 V coils', 'Feeds and lowers each ram on its own: a proportional flow valve, a check valve and a lowering '
                    'valve each, a pressure sensor on each line and a relief valve.', {'class size': 'ASSUMPTION'}, 'buy', mass_override=11.0),
            Location(), (0, 200, 300), 'HYD')
    # ── the 2 arm controller cabinets east of the door, each on a plinth with a gland plate ─────────────────────────
    acb = None
    RIS = {}
    for side in ('W', 'E'):
        cc = CB[f'arm{side}']
        xc, hw_, dz = cc['x'] * M, cc['w'] * M / 2, cc['d'] * M
        ris = {'pow': xc - 30 if side == 'W' else xc + 40, 'dat': xc + 40 if side == 'W' else xc - 30, 'fed': xc + 110}
        RIS[side] = ris
        pl = bx(-hw_, hw_, 0, 100, north - dz, north).cut(bx(-hw_ + 10, hw_ - 10, 4, 90, north - dz + 10, north - 10))
        for key, rr in (('pow', 31.7), ('dat', 25.2), ('fed', 25.2)):
            pl = pl.cut(cyl_y(rr, -1, 5, x=ris[key] - xc, z=RISER_Z))
        m.place(bay, mk(m, f'TB-APL{side}', 'Arm controller plinth with its gland plate, steel 100 mm', pl, 'steel_paint', 'structure', 'catalogue part',
                        f'{2 * hw_:.0f} x {dz:.0f} x 100', 'RAL 7022', 'Lifts an arm\'s controller off the floor. Its 3 conduits come up '
                        'through its gland plate, and the head drive box\'s 2 lines pass through it from one conduit to the next.', {}, 'buy'),
                loc(xc, 0, 0), (0, 0, 300), 'CONTROL')
        if acb is None:
            body = bx(-hw_, hw_, 100, 100 + cc['h'] * M, north - dz, north).edges('|Y').fillet(6)
            acb = mk(m, 'TB-ACB', 'Robot arm controller cabinet, IP54', body, 'steel_paint', 'electrical', 'catalogue part (bought with the arm), UL 1740',
                     f'{2 * hw_:.0f} x {cc["h"] * M:.0f} x {dz:.0f}', 'IP54',
                     'Drives one arm\'s 6 joints and its track\'s motor as a 7th axis, and limits the arm\'s speed and space safely.',
                     {'supply': '480 V, 3 phase, about 8 kVA (class)', 'safety': 'safe speed and safe space monitoring, PL d (class)',
                      'class size': 'ASSUMPTION'}, 'buy', mass_override=150.0)
        m.place(bay, acb, loc(xc, 0, 0), (0, 0, 400), 'CONTROL')
    # ── the cable pit in front of the bay cabinet: deeper than v1's, with lines through its south and east walls ─────
    pz1 = cz0 + 50
    holes.append(bx(PIT_X[0], PIT_X[1], PIT_D - 1, 1, PIT_Z, pz1))
    cov = bx(PIT_X[0] + 5, PIT_X[1] - 5, -10, 0, PIT_Z + 5, cz0 - 10)
    m.place(bay, mk(m, 'TB-PTC', 'Cable pit cover, galvanised checker plate', cov, 'steel', 'structure', 'checker plate 10 mm',
                    f'{PIT_X[1] - PIT_X[0] - 10:.0f} x {cz0 - 10 - PIT_Z - 5:.0f}', 'S235, galvanised, R11 slip',
                    'Covers the pit flush with the floor, in front of the cabinet. A person stands on it to open the cabinet. The lines '
                    'drop into the pit through the open slot along its north edge, under the cabinet\'s front.', {}),
            Location(), (0, 80, -200), 'CONTROL')
    south, east = [], []                                # the lines through the pit's walls: (x, y, r) and (z, y, r)
    vz = hz0 + 70
    zf, zr = T['lift']['postZ'][0] * M, T['lift']['postZ'][1] * M
    for tag, xl, zp in (('F', 3060.0, zf), ('R', 3130.0, zr)):
        pts = [(xl, 805.0, vz), (xl, 805.0, 6410.0), (xl, LV_P, 6410.0), (xl, LV_P, zp), (2000.0, LV_P, zp), (1100.0, tb.PIPE_Y, zp), (160.0, tb.PIPE_Y, zp)]
        pd = pipe(m, f'TB-HP{tag}', f'Hydraulic pipe to the {"front" if tag == "F" else "rear"} ram, 35 x 2.5 steel', pts,
                  'Carries the oil from its valve to its ram\'s barrel, under the slab and under the west track\'s pit in a sand bed, wrapped.')
        it = m.place(bay, pd, Location(), (0, -200, 0), 'HYD')
        it.yard_hidden = True
        south.append((xl, LV_P, 17.5))
    ZS = PIT_Z + 5
    XE = PIT_X[0] + 5
    S_ = C['turnStand']
    sx, sz, _ = SCANNERS[1]
    CDS = {
        'TB-CRF': ('Conduit to the front post\'s reel pocket, 50 mm', 25.0, 250.0,
                   [(3350.0, LV_L, ZS), (3350.0, LV_L, zf), (2000.0, LV_L, zf), (1000.0, tb.REEL_CD_Y, zf), (tb.REEL_X[1], tb.REEL_CD_Y, zf)],
                   'Carries the front post\'s reel supply and its casing cable from the pit, under the west track\'s pit.'),
        'TB-CRR': ('Conduit to the rear post\'s reel pocket, 50 mm', 25.0, 200.0,
                   [(3450.0, LV_L, ZS), (3450.0, LV_L, -1250.0), (2000.0, LV_L, -1250.0), (1000.0, tb.REEL_CD_Y, -1250.0), (-700.0, tb.REEL_CD_Y, -1250.0),
                    (-700.0, tb.REEL_CD_Y, zr), (-tb.REEL_X[1], tb.REEL_CD_Y, zr)],
                   'Carries the rear post\'s reel supply and its casing cable under the west track\'s pit and round the rear casing.'),
        'TB-CFW': ('Conduit, bay cabinet to the west arm\'s controller, 50 mm', 25.0, 200.0,
                   [(2880.0, LV_B, ZS), (2880.0, LV_B, 5760.0), (RIS['W']['fed'], LV_B, 5760.0), (RIS['W']['fed'], LV_B, RISER_Z), (RIS['W']['fed'], 4.0, RISER_Z)],
                   'Carries the west arm controller\'s feeder and network, and the west head drive box\'s 2 lines, under the door\'s sill.'),
        'TB-CFE': ('Conduit, bay cabinet to the east arm\'s controller, 50 mm', 25.0, 200.0,
                   [(2960.0, LV_B, ZS), (2960.0, LV_B, 5680.0), (RIS['E']['fed'], LV_B, 5680.0), (RIS['E']['fed'], LV_B, RISER_Z), (RIS['E']['fed'], 4.0, RISER_Z)],
                   'Carries the east arm controller\'s feeder and network, and the east head drive box\'s 2 lines, under the door\'s sill.'),
        'TB-CPW': ('Conduit, west arm\'s controller to its track, power, 63 mm', 31.5, 250.0,
                   [(RIS['W']['pow'], 4.0, RISER_Z), (RIS['W']['pow'], LV_A, RISER_Z), (RIS['W']['pow'], LV_A, 5450.0), (CX + TRAY_X[0], LV_A, 5450.0),
                    (CX + TRAY_X[0], LV_A, 4744.0)], 'Carries the west arm\'s motor cable and its track motor\'s cable to the west track\'s pit.'),
        'TB-CDW': ('Conduit, west arm\'s controller to its track, data, 50 mm', 25.0, 200.0,
                   [(RIS['W']['dat'], 4.0, RISER_Z), (RIS['W']['dat'], LV_A, RISER_Z), (RIS['W']['dat'], LV_A, 5520.0), (CX + TRAY_X[1], LV_A, 5520.0),
                    (CX + TRAY_X[1], LV_A, 4744.0)], 'Carries the west arm\'s data cable and the west head drive box\'s 2 lines to the west track\'s pit.'),
        'TB-CPE': ('Conduit, east arm\'s controller to its track, power, 63 mm', 31.5, 250.0,
                   [(RIS['E']['pow'], 4.0, RISER_Z), (RIS['E']['pow'], LV_A, RISER_Z), (RIS['E']['pow'], LV_A, 5220.0), (-CX - TRAY_X[0], LV_A, 5220.0),
                    (-CX - TRAY_X[0], LV_A, 4744.0)], 'Carries the east arm\'s motor cable and its track motor\'s cable to the east track\'s pit.'),
        'TB-CDE': ('Conduit, east arm\'s controller to its track, data, 50 mm', 25.0, 200.0,
                   [(RIS['E']['dat'], 4.0, RISER_Z), (RIS['E']['dat'], LV_A, RISER_Z), (RIS['E']['dat'], LV_A, 5150.0), (-CX - TRAY_X[1], LV_A, 5150.0),
                    (-CX - TRAY_X[1], LV_A, 4744.0)], 'Carries the east arm\'s data cable and the east head drive box\'s 2 lines to the east track\'s pit.'),
        'TB-CWW': ('Conduit to the west wall\'s junction box, 32 mm', 16.0, 150.0,
                   [(WALL_BOX[0], LV_A, ZS), (WALL_BOX[0], LV_A, WALL_BOX[1]), (WALL_BOX[0], 0.0, WALL_BOX[1])],
                   'Carries the west wall\'s and tool station\'s bus cable from the pit.'),
        'TB-CWE': ('Conduit to the east wall\'s junction box, 32 mm', 16.0, 150.0,
                   [(XE, LV_D, 6050.0), (-WALL_BOX[0], LV_D, 6050.0), (-WALL_BOX[0], LV_D, WALL_BOX[1]), (-WALL_BOX[0], 0.0, WALL_BOX[1])],
                   'Carries the east wall\'s and tool station\'s bus cable under the floor from the pit.'),
        'TB-CS1': ('Conduit to the south-west safety scanner, 32 mm', 16.0, 150.0,
                   [(3900.0, LV_A, ZS), (3900.0, LV_A, -6600.0), (3900.0, 0.0, -6600.0)], 'Carries the south-west scanner\'s cable from the pit.'),
        'TB-CS2': ('Conduit to the north-east safety scanner, 32 mm', 16.0, 150.0,
                   [(XE, LV_D, sz), (sx + 50, LV_D, sz), (sx + 50, 0.0, sz)], 'Carries the north-east scanner\'s cable under the floor from the pit.'),
        'TB-CES': ('Conduit to the south emergency stop post, 32 mm', 16.0, 90.0,
                   [(3800.0, LV_A, ZS), (3800.0, LV_A, ESTOP_POST[1]), (ESTOP_POST[0], LV_A, ESTOP_POST[1]), (ESTOP_POST[0], 0.0, ESTOP_POST[1])],
                   'Carries the south emergency stop\'s cable from the pit.'),
        'TB-CTN': ('Conduit to the turn stand\'s recess, 50 mm, for stage 2', 25.0, 200.0,
                   [(XE, TURN_DUCT_Y, 6300.0), (0.0, TURN_DUCT_Y, 6300.0), (0.0, TURN_DUCT_Y, S_['z'] * M + S_['r'] * M - 6)],
                   'Cast in the slab for stage 2: the turn stand\'s power and network come through it. A pull cord lies in it until then.'),
    }
    for pid, (name, r, bend, pts, fn) in CDS.items():
        pd = conduit(m, pid, name, pts, r, bend, fn)
        it = m.place(bay, pd, Location(), (0, -150, 0), 'TURN' if pid == 'TB-CTN' else 'CONTROL')
        it.yard_hidden = True
        for q in (pts[0], pts[-1]):
            if abs(q[2] - ZS) < 1e-6 and PIT_X[0] < q[0] < PIT_X[1]:
                south.append((q[0], q[1], r))
            if abs(q[0] - XE) < 1e-6:
                east.append((q[2], q[1], r))
            if abs(q[1]) < 5:
                holes.append(cyl_y(r + 1, -251, 1, x=q[0], z=q[2]))
    liner = bx(PIT_X[0], PIT_X[1], PIT_D, 0, PIT_Z, pz1).cut(bx(PIT_X[0] + 5, PIT_X[1] - 5, PIT_D + 5, 1, PIT_Z + 5, pz1 - 5))
    for (x, y, r) in south:
        liner = liner.cut(cyl_z(r + 0.5, PIT_Z - 1, PIT_Z + 6, x=x, y=y))
    for (z, y, r) in east:
        liner = liner.cut(cyl_x(r + 0.5, PIT_X[0] - 1, PIT_X[0] + 6, y=y, z=z))
    m.place(bay, mk(m, 'TB-PTL', 'Cable pit liner, galvanised steel', liner, 'steel', 'structure', 'welded sheet 5 mm',
                    f'{PIT_X[1] - PIT_X[0]:.0f} x {pz1 - PIT_Z:.0f} x {-PIT_D:.0f}', 'S235, hot-dip galvanised',
                    'Lines the pit in front of the cabinet. The lift\'s lines, the feeders to the arm controllers and the west side\'s '
                    'cables leave it through its south wall, and the east side\'s through its east wall.', {}),
            Location(), (0, -300, -200), 'CONTROL')
    # ── each wall's junction box on the floor, over its conduit ─────────────────────────────────────────────────
    wjb = bx(-60, 60, 0, 160, -60, 60).cut(cyl_y(13, -1, 20))
    wpd = mk(m, 'TB-WJB', 'Wall junction box, IP65, on the floor', wjb, 'steel_paint', 'electrical', 'EN 62208', '120 x 160 x 120', 'IP65',
             'Stands on the floor at the wall\'s north end over its conduit. The wall\'s bus cable comes up into it and goes on to the '
             'IO-Link masters and the torque check.', {}, 'buy', mass_override=1.5)
    for sgn in (1, -1):
        m.place(bay, wpd, loc(sgn * WALL_BOX[0], 0, WALL_BOX[1]), (sgn * 60, 0, 0), 'WALL')
    # ── safety: 2 floor scanners at opposite corners, an emergency stop post at the south door ─────────────────────
    ped = (bx(-80, 80, 0, 12, -80, 80).union(bx(-40, 40, 12, 180, -40, 40)).cut(cyl_y(13, -1, 13, x=-50)))
    for (dx, dz) in ((-60, -60), (-60, 60), (60, -60), (60, 60)):
        ped = ped.cut(cyl_y(std.HOLE[12] / 2, -1, 13, x=dx, z=dz))
    ped_pd = mk(m, 'TB-SCP', 'Safety scanner pedestal, steel', ped, 'steel_yellow', 'structure', 'welded plate and tube', '160 x 160 x 180',
                'S235, painted', 'Holds a safety scanner 0.25 m over the floor, out of the cars\' and the arms\' way. Its cable comes up '
                'through its base plate.', {})
    scn = mk(m, 'TB-SCN', 'Safety laser scanner, 275 degrees, PL d, IP65', cyl_y(55, 180, 330), 'pa66_yellow', 'sensor',
             'IEC 61496-3, ISO 13849-1 PL d', 'D 110 x 150', 'IP65', 'Watches the bay\'s floor. If a person is in the bay while the cell '
             'runs, it stops the cell. The lift lowers only with the floor clear.', {'protective field': 'up to 9 m radius (class)',
                                                                                    'class size': 'ASSUMPTION'}, 'buy', mass_override=1.3)
    for (xs, zs_, turn) in SCANNERS:
        m.place(bay, ped_pd, loc(xs, 0, zs_, ry=turn), (0, 0, 0), 'SAFETY')
        for (dx, dz) in ((-60, -60), (-60, 60), (60, -60), (60, 60)):
            m.place(bay, anchor_bolt(m, 12, 100), std.orient((xs + dx, 12, zs_ + dz), (0, -1, 0)), (0, 40, 0), 'SAFETY')
        m.place(bay, scn, loc(xs, 0, zs_), (0, 100, 0), 'SAFETY')
    ex, ez = ESTOP_POST
    est = (bx(ex - 60, ex + 60, 0, 12, ez - 60, ez + 60).union(bx(ex - 30, ex + 30, 12, 1050, ez - 30, ez + 30))
           .union(bx(ex - 50, ex + 50, 1050, 1150, ez - 50, ez + 50)).cut(cyl_y(13, -1, 13, x=ex, z=ez)))
    for (dx, dz) in ((-45, -45), (-45, 45), (45, -45), (45, 45)):
        est = est.cut(cyl_y(std.HOLE[12] / 2, -1, 13, x=ex + dx, z=ez + dz))
    m.place(bay, mk(m, 'TB-ESP', 'Emergency stop post with its box, steel', est, 'steel_yellow', 'structure', 'welded tube 60 x 60', '120 x 120 x 1150',
                    'S235, painted yellow', 'Stands beside the south door, where a person comes into the bay.', {}), Location(), (0, 0, 0), 'SAFETY')
    for (dx, dz) in ((-45, -45), (-45, 45), (45, -45), (45, 45)):
        m.place(bay, anchor_bolt(m, 12, 100), std.orient((ex + dx, 12, ez + dz), (0, -1, 0)), (0, 40, 0), 'SAFETY')
    btn = cyl_z(20, ez + 50, ez + 70, x=ex, y=1100).union(cyl_z(30, ez + 70, ez + 90, x=ex, y=1100))
    m.place(bay, mk(m, 'TB-ESB', 'Emergency stop button, red mushroom, 2 NC contacts', btn, 'pa66_red', 'electrical', 'IEC 60947-5-5, ISO 13850',
                    'D 60', 'IP66', 'Stops every motion in the bay and holds it stopped until it is reset at the cabinet.', {}, 'buy'),
            Location(), (0, 0, 100), 'SAFETY')
    # ── the feed and the site network: 2 conduits up the north wall from the cabinet's top to the building's cable tray ──
    tray = bx(2700, 4200, 4400, 4500, north - 300, north).cut(bx(2710, 4190, 4410, 4500, north - 290, north - 10))
    m.place(bay, mk(m, 'TB-BTR', 'Building cable tray (the building\'s, for context)', tray, 'steel', 'structure', 'cable ladder 300 x 100',
                    '1500 x 300 x 100', 'galvanised', 'The ops building\'s cable tray along the bay\'s north wall: the bay\'s feed and its '
                    'site network arrive on it from TX-AUX and the office.', {}, reference=True), Location(), (0, 200, 0), 'CONTROL')
    fd = conduit(m, 'TB-CFD', 'Conduit, the bay\'s feed, building tray to the cabinet, 50 mm', [(3900.0, CAB_Y[1], north - 40), (3900.0, 4400.0, north - 40)],
                 25.0, 200.0, 'Carries the bay\'s 480 V feed down the north wall from the building\'s tray to the cabinet\'s top.')
    m.place(bay, fd, Location(), (0, 100, 0), 'CONTROL')
    nw = conduit(m, 'TB-CNW', 'Conduit, the site network, building tray to the cabinet, 25 mm', [(3800.0, CAB_Y[1], north - 40), (3800.0, 4400.0, north - 40)],
                 12.5, 100.0, 'Carries the site network\'s fibre down the north wall to the cabinet\'s top.')
    m.place(bay, nw, Location(), (0, 100, 0), 'CONTROL')
    return holes


# ═════════════════════════════════════════════════════════════════════════ THE CABLE SCHEDULE ═══
def build_cables(m: Model, T: dict, C: dict, site: dict) -> None:
    from ..cables import chain_mm
    P = m.parts
    F = {f.id: f for f in m.flexes}
    _rect = tb._rect
    GLAND = tb.GLAND
    cd = lambda pid: P[pid].path_mm                     # noqa: E731

    def cb(pid):
        b = P[pid].spec.get('bend', '')
        return float(b.split()[1]) if b.startswith('R ') else None

    def pit_s(x_m, y_m):
        return _rect(GLAND, (GLAND[0], y_m, GLAND[2]), (x_m, y_m, GLAND[2]), (x_m, y_m, PIT_Z + 5))

    def pit_e(z_m, y_m):
        return _rect(GLAND, (GLAND[0], y_m, GLAND[2]), (GLAND[0], y_m, z_m), (PIT_X[0] + 5, y_m, z_m))
    sb = max(site['serviceBays'], key=lambda b: b['feedM'])
    sb_txt = '; '.join(f"bay {b['bay']}: {b['feedM']:.1f} m" for b in site['serviceBays'])
    nb_txt = '; '.join(f"bay {b['bay']}: {b['fibreM']:.1f} m" for b in site['serviceBays'])
    CAB_TAIL = 'about 1 m inside the bay cabinet to its terminal (ASSUMPTION)'
    ACB_TAIL = 'about 1 m inside the arm\'s controller cabinet (ASSUMPTION)'
    DEV_TAIL = 'about 0.3 m at the device to its connector or gland (ASSUMPTION)'
    HDB_TAIL = 'about 0.6 m inside the head drive box (ASSUMPTION)'

    def L(lid, name, kind, od, spec, a, b, sub, bf, bm, ta=1000.0, tb_=300.0, tails='', notes=None):
        return m.cable(lid, name, kind, od, spec, a, b, sub, bend_fixed=bf, bend_moving=bm, tail_a=ta, tail_b=tb_,
                       tails=tails or f'{CAB_TAIL}; {DEV_TAIL}', notes=list(notes or []))

    # ── 1. the site: the bay's feed and its network, the doors ───────────────────────────────────────────────────
    ln = L('TB-FEED', 'Bay feed 480 V, 3 phase', 'power', 22.0, f"{sb['conductor']}, THHN/THWN-2 in conduit and duct bank (siteService.ts)",
           'TX-AUX\'s low-voltage board, a 60 A 3-pole breaker', 'the bay cabinet\'s main switch (TB-BCB)', 'CONTROL', 135.0, 135.0, 2000.0, 1000.0,
           'TX-AUX\'s cable compartment and the make-off there (siteService.SERVICE_FEED_ALLOWANCE); about 1 m inside the cabinet to the '
           'main switch (ASSUMPTION)',
           [f"design current {sb['designAmps']:.1f} A by NEC 670.4(A) with each arm controller at 8 kVA (class, ASSUMPTION), drop "
            f"{sb['dropPct']:.2f} % to the farther bay, fault current at the cabinet {sb['faultKa']:.2f} kA or less: the cabinet's "
            'short-circuit rating is 10 kA (siteService.ts)', f'site length {sb_txt}'])
    ln.run('site', '', 'from TX-AUX out of the battery yard, up the strip west of the office, in through the building\'s west wall and along '
           'its cable tray on the north wall (siteService.ts: the longer bay\'s)', sb['feedM'] * M)
    ln.run('conduit', 'TB-CFD', 'down the bay\'s north wall from the tray to the cabinet\'s top', cd('TB-CFD'), bend=cb('TB-CFD'))
    ln = L('TB-SNET', 'Site network fibre, single-mode, 4 cores', 'network', 6.0, 'OS2, 4 cores, indoor/outdoor tight buffer',
           'the depot\'s network switch in the office (siteFeeders.NETWORK_SWITCH)', 'the bay cabinet\'s network switch', 'CONTROL', 60.0, 60.0,
           3000.0, 1000.0, 'a service loop at the office\'s switch (siteFeeders.NETWORK_ALLOWANCE); about 1 m inside the cabinet', [f'site length {nb_txt}'])
    ln.run('site', '', 'from the office\'s switch along the building\'s cable tray (siteService.ts: the longer bay\'s)',
           max(b['fibreM'] for b in site['serviceBays']) * M)
    ln.run('conduit', 'TB-CNW', 'down the bay\'s north wall from the tray to the cabinet\'s top', cd('TB-CNW'), bend=cb('TB-CNW'))
    for tag, where, metres in (('N', 'the north door\'s operator, beside the cabinet', 4000.0), ('S', 'the south door\'s operator, along '
                                                                                                      'the bay\'s west wall', 18000.0)):
        ln = L(f'TB-DR{tag}C', f'{"North" if tag == "N" else "South"} door interlock cable, 4 x 18 AWG', 'safety', 7.0,
               'PVC, 600 V, shielded', 'the safety controller in the bay cabinet', where, 'SAFETY', 30.0, 30.0)
        ln.run('site', 'TB-BCB', 'inside the bay cabinet from the safety controller to its top', 1500.0, tol=300.0)
        ln.run('conduit', 'TB-CNW', 'up the north wall to the building\'s tray, beside the fibre', cd('TB-CNW'), bend=cb('TB-CNW'))
        ln.run('site', '', f'along the building\'s tray to {where} (ASSUMPTION: the doors are the building\'s; their closed contacts '
               'keep the cell from running with a door open)', metres, tol=1000.0)
    ln = L('TB-BCNC', 'Beacon cable, 5 x 20 AWG', 'control', 7.0, 'PUR, 300 V', 'the bay cabinet\'s I/O', 'the status beacon (TB-BCN)', 'SAFETY', 28.0, 28.0)
    ln.run('site', 'TB-BCB', 'inside the bay cabinet up to its top and through it to the beacon', 2200.0, tol=300.0)
    # ── 2. the lift, as v1's, by its new conduits ────────────────────────────────────────────────────────────────
    HPU, HPU_TANK = tb.HPU, tb.HPU_TANK
    hm = _rect(GLAND, (GLAND[0], -100, GLAND[2]), (HPU[0] + 255, -100, GLAND[2]), (HPU[0] + 255, HPU_TANK + 200, GLAND[2]),
               (HPU[0] + 255, HPU_TANK + 200, 6670.0))
    ln = L('TB-HPUC', 'Lift pump motor cable, 4 x 14 AWG', 'power', 11.0, 'TC-ER, 600 V, 90 °C', 'the pump\'s motor circuit protector in the bay cabinet',
           'the pump motor\'s terminal box (TB-HPM)', 'HYD', 45.0, 45.0)
    ln.run('site', 'TB-BCB', 'inside the bay cabinet from the motor circuit protector to its gland plate', 1200.0, tol=300.0)
    ln.run('duct', 'TB-PTL', 'down into the pit, west under the power unit and up its front to the motor\'s terminal box', hm, tol=200.0)
    vm = _rect(GLAND, (GLAND[0], -100, GLAND[2]), (HPU[1] - 95, -100, GLAND[2]), (HPU[1] - 95, HPU_TANK + 110, GLAND[2]),
               (HPU[1] - 95, HPU_TANK + 110, 6590.0))
    ln = L('TB-HPVC', 'Lift valve block cable, 12 x 18 AWG', 'control', 12.0, 'TC-ER, 600 V, oil resistant', 'the lift\'s I/O in the bay cabinet',
           'the valve block\'s connector (TB-HPV): 6 coils, 2 pressure sensors, the level and temperature switch', 'HYD', 50.0, 50.0)
    ln.run('site', 'TB-BCB', 'inside the bay cabinet from the lift\'s I/O to its gland plate', 1200.0, tol=300.0)
    ln.run('duct', 'TB-PTL', 'down into the pit, west under the power unit and up its front to the valve block', vm, tol=200.0)
    for tag, word in (('F', 'front'), ('R', 'rear')):
        ln = m.cable(f'TB-HP{tag}', f'Oil pipe to the {word} ram, 35 x 2.5 steel', 'hydraulic', 35.0, 'EN 10305-4, 35 x 2.5, wrapped for burial',
                     'its valve on the valve block (TB-HPV)', f'the {word} ram\'s barrel port (TB-BPB)', 'HYD', bend_fixed=105.0, bend_moving=105.0,
                     tails='the valve block\'s and the port\'s fittings take its ends')
        ln.run('drawn', f'TB-HP{tag}', 'from its valve down the power unit\'s front into the pit, south under the slab and the west track\'s '
               'pit, and west into the casing to the barrel\'s top', cd(f'TB-HP{tag}'), bend=105.0)
        cdid = f'TB-CR{tag}'
        x_m = 3350.0 if tag == 'F' else 3450.0
        ln = L(f'TB-LRS{tag}', f'{word.capitalize()} post reel supply, hybrid 48 V and Ethernet', 'hybrid', 12.0,
               '2 x 2.5 mm2 + Cat 5e, PUR, 600 V', 'the lift\'s 48 V supply and switch in the bay cabinet', f'the {word} post\'s spring reel (TB-SCR)',
               'PADS', 60.0, 60.0)
        ln.run('site', 'TB-BCB', 'inside the bay cabinet to its gland plate', 1200.0, tol=300.0)
        ln.run('duct', 'TB-PTL', 'down into the pit and out of its south wall', pit_s(x_m, LV_L), tol=150.0)
        ln.run('conduit', cdid, 'in its conduit under the slab to the reel pocket', cd(cdid), bend=cb(cdid))
        ln.run('duct', 'TB-PAN', 'across the reel pocket from the conduit\'s mouth to the reel\'s terminal', 250.0, tol=50.0)
        ln = m.cable(f'TB-RLC{tag}', f'{word.capitalize()} post reel cable, hybrid, 2.5 m on the reel', 'hybrid', 12.0,
                     '2 x 2.5 mm2 + Cat 5e, PUR, for spring reels (bought with the reel)', f'the {word} post\'s spring reel (TB-SCR)',
                     f'the {word} saddle\'s junction box (TB-SJB)', 'PADS', bend_fixed=60.0, bend_moving=90.0, tail_a=0.0, tail_b=300.0,
                     tails=f'the reel holds the line; {DEV_TAIL}')
        ln.run('reel', f'TB-RLC{tag}', 'on its spring reel, paid out straight up to the saddle as the ram rises', F[f'TB-RLC{tag}'].lmax,
               moving=True, flex=F[f'TB-RLC{tag}'])
        ln = L(f'TB-LCC{tag}', f'{word.capitalize()} casing cable, 7 x 18 AWG', 'control', 9.0, 'PUR, oil resistant, 600 V',
               'the lift\'s I/O in the bay cabinet', f'the {word} casing\'s 2 pawls and its ram position sensor (TB-PWL, TB-DWS)', 'LIFT', 36.0, 36.0)
        ln.run('site', 'TB-BCB', 'inside the bay cabinet to its gland plate', 1200.0, tol=300.0)
        ln.run('duct', 'TB-PTL', 'down into the pit and out of its south wall', pit_s(x_m, LV_L), tol=150.0)
        ln.run('conduit', cdid, 'in the reel\'s conduit under the slab to the reel pocket', cd(cdid), bend=cb(cdid))
        ln.run('duct', 'TB-PAN', 'across the reel pocket to its sleeve into the casing', 200.0, tol=50.0)
        ln.run('conduit', 'TB-CSV', 'in its sleeve from the pocket into the casing', tb.REEL_X[0] - 6 - T['lift']['casingD'] * M / 2)
        ln.run('arm', 'TB-CAS', 'inside the casing, clipped to its wall, to the 2 pawls and the position sensor', 1300.0, tol=200.0)
        for side in ('W', 'E'):
            ln = m.cable(f'TB-ARM{tag}{side}', f'{word.capitalize()} {"west" if side == "W" else "east"} lift arm cable, hybrid', 'hybrid', 8.0,
                         'PUR, 48 V power + EtherCAT, high flex', f'the {word} saddle\'s junction box (TB-SJB)',
                         'the arm\'s swing drive, its slide\'s motor, the pad\'s load cell and camera', 'ARMS', bend_fixed=32.0, bend_moving=60.0,
                         tail_a=300.0, tail_b=300.0, tails=f'{DEV_TAIL}, at each end')
            ln.run('arm', 'TB-SAD', 'inside the saddle, up through the swing drive\'s hollow centre with a loop for the swing, along the '
                   'arm to its slide motor and on, with a coil for the slide, to the pad', 1600.0, tol=250.0)
    # ── 3. each arm: its controller's feed, the 5 lines in its track's chain, the head's lines up the arm ────────────
    Lv = _levels(C)
    for tag in ('W', 'E'):
        word = 'west' if tag == 'W' else 'east'
        fed, cpw, cdw = f'TB-CF{tag}', f'TB-CP{tag}', f'TB-CD{tag}'
        x_f = 2880.0 if tag == 'W' else 2960.0
        tray = next(pid for pid in P if pid.startswith('TB-TTR') and any(it.part.id == pid for it in _items(m, f'Side{tag}')))
        tray_mm = float(tray[6:]) - 400.0
        for lid, name, kind, od, spec, to in (
                (f'TB-ACF{tag}', f'{word.capitalize()} arm controller feeder 480 V, 4 x 10 AWG', 'power', 14.0, 'TC-ER, 600 V, 90 °C (30 A: NEC 240.4(D))',
                 f'the {word} arm\'s controller cabinet, its main switch (TB-ACB)'),
                (f'TB-ACN{tag}', f'{word.capitalize()} arm controller network, EtherCAT with safety', 'network', 7.0, 'EtherCAT, PUR, shielded',
                 f'the {word} arm\'s controller cabinet (TB-ACB)')):
            ln = L(lid, name, kind, od, spec, 'its feeder in the bay cabinet' if kind == 'power' else 'the cell controller in the bay cabinet', to,
                   'CONTROL', 4 * od, 4 * od, 1000.0, 1000.0, f'{CAB_TAIL}; {ACB_TAIL}')
            ln.run('site', 'TB-BCB', 'inside the bay cabinet to its gland plate', 1200.0, tol=300.0)
            ln.run('duct', 'TB-PTL', 'down into the pit and out of its south wall', pit_s(x_f, LV_B), tol=150.0)
            ln.run('conduit', fed, 'in its conduit under the door\'s sill, up into the controller\'s plinth', cd(fed), bend=cb(fed))
        tcn = F[f'TB-TCN{tag}']
        for (stem, name, od) in CHAIN_LINES:
            lid = f'TB-{stem}{tag}'
            from_bay = stem in ('HFD', 'HEC')
            kind = {'AMC': 'power', 'ADC': 'control', 'TMC': 'hybrid', 'HFD': 'power', 'HEC': 'network'}[stem]
            spec = {'AMC': 'the arm maker\'s motor cable for a track, chain rated', 'ADC': 'the arm maker\'s data cable for a track, chain rated',
                    'TMC': 'servo hybrid 4G2.5 with brake and feedback, chain rated', 'HFD': '4G2.5 mm2, chain rated, 1000 V', 'HEC': 'EtherCAT with safety, chain rated, PUR'}[stem]
            frm = {'AMC': f'the {word} arm\'s controller cabinet (TB-ACB)', 'ADC': f'the {word} arm\'s controller cabinet (TB-ACB)',
                   'TMC': f'the 7th axis drive in the {word} arm\'s controller cabinet (TB-ACB)', 'HFD': 'its head drive box feeder (15 A) in the bay cabinet',
                   'HEC': 'the cell controller in the bay cabinet'}[stem]
            to = {'AMC': 'the arm\'s base connector (TB-AB0)', 'ADC': 'the arm\'s base connector (TB-AB0)', 'TMC': 'the track\'s motor (TB-TDM)',
                  'HFD': 'the head drive box (TB-HDB)', 'HEC': 'the head drive box (TB-HDB)'}[stem]
            bm = {'AMC': 195.0, 'ADC': 120.0, 'TMC': 130.0, 'HFD': 110.0, 'HEC': 70.0}[stem]
            ln = L(lid, f'{word.capitalize()} {name[0].lower()}{name[1:]}', kind, od, spec, frm, to, 'ARM' if stem in ('AMC', 'ADC') else ('TRACK' if stem == 'TMC' else 'HEADDRV'),
                   4 * od, bm, 1000.0, 600.0 if from_bay else 300.0, f'{CAB_TAIL if from_bay else ACB_TAIL}; {HDB_TAIL if from_bay else DEV_TAIL}')
            if from_bay:
                ln.run('site', 'TB-BCB', 'inside the bay cabinet to its gland plate', 1200.0, tol=300.0)
                ln.run('duct', 'TB-PTL', 'down into the pit and out of its south wall', pit_s(x_f, LV_B), tol=150.0)
                ln.run('conduit', fed, 'in the controller\'s feed conduit under the door\'s sill, up into the controller\'s plinth', cd(fed), bend=cb(fed))
                ln.run('duct', f'TB-APL{tag}', 'across the plinth from one conduit to the next', 300.0, tol=60.0)
            via = cpw if stem in ('AMC', 'TMC') else cdw
            ln.run('conduit', via, 'in its conduit under the slab from the controller\'s plinth to the track\'s pit', cd(via), bend=cb(via))
            ln.run('duct', tray, 'along the tray on the pit\'s floor', tray_mm, tol=150.0)
            ln.run('duct', 'TB-TPN', 'through the notch into the trench and along its floor to the chain\'s fixed end',
                   _rect((TRAY_X[0], Lv['FL'], 0), (0, Lv['FL'], 0), (0, Lv['yLo'], 0), (0, Lv['yLo'], 350.0)), tol=80.0)
            mm, rb = chain_mm(tcn, lid)
            ln.run('chain', f'TB-TCN{tag}', 'in the track\'s cable chain, in its own lane', mm, bend=rb, moving=True)
            ln.run('duct', 'TB-TCP', 'out of the chain\'s moving end and up inside the chain post to the deck', 80.0 - Lv['yUp'] + 60.0, tol=40.0)
            if stem in ('AMC', 'ADC'):
                ln.run('duct', 'TB-TJB', 'through the carriage\'s junction box to the arm\'s base connector', 500.0, tol=80.0)
            elif stem == 'TMC':
                ln.run('duct', 'TB-TJB', 'through the carriage\'s junction box', 250.0, tol=50.0)
                ln.run('arm', 'TB-TDK', 'under the deck and down the leg toward the car, clipped, to the motor under the cover', 1500.0, tol=200.0)
            else:
                ln.run('duct', 'TB-TJB', 'through the carriage\'s junction box', 250.0, tol=50.0)
                ln.run('arm', 'TB-AL2', 'up the arm in its maker\'s cable guide: round J1 with a loop for its turn, up the upper arm and '
                       'over the elbow to the head drive box', 3400.0, tol=300.0, moving=True, bend=bm)
        # the head's lines: from the head drive box through the forearm and the hollow wrist, in the head cable to the head
        hln = f'TB-HLN{tag}'
        wrist = 1750.0
        for (lid, name, od) in tb.zchain_lines(tag):
            what = lid[len(f'TB-{tag}'):]
            kind = 'network' if what.startswith('CAM') else 'hybrid'
            k = int(what[2]) if what.startswith('NR') else 0
            to = (f'nutrunner spindle {k} (TB-SPM)' if k else {'HBUS': 'the head\'s junction box (TB-HJB)', 'CAM3': 'the 3D camera (TB-C3D)',
                                                               'CAMA': 'the axis camera (TB-CAX)'}[what])
            frm = (f'nutrunner drive {k} in the head drive box' if k else {'HBUS': 'the DC bus supply in the head drive box',
                                                                          'CAM3': 'the vision switch in the head drive box',
                                                                          'CAMA': 'the vision switch in the head drive box'}[what])
            ln = m.cable(lid, name, kind, od, {'HBUS': 'servo bus hybrid: DC power, EtherCAT and safety, torsion rated',
                                              'CAM3': 'Cat 6A, torsion rated', 'CAMA': 'Cat 6A, torsion rated'}.get(what, 'nutrunner tool cable, torsion rated'),
                         frm, to, 'NUTS' if k else ('VISION' if what.startswith('CAM') else 'HEAD'), bend_fixed=4 * od, bend_moving=75.0,
                         tail_a=600.0, tail_b=300.0, tails=f'{HDB_TAIL}; {DEV_TAIL}')
            ln.run('arm', 'TB-AL4', 'out of the drive box, inside the forearm and through the hollow wrist to the flange, with the twist '
                   'the wrist\'s 3 joints ask taken along its length', wrist, tol=200.0, moving=True, bend=75.0)
            ln.run('duct', hln, 'in the head cable\'s sleeve down through the force sensor and the hanger, round to the head\'s junction box',
                   P[hln].path_mm, bend=75.0)
            if what == 'HBUS':
                continue
            if k:
                ln.run('arm', 'TB-HSG', f'inside the head to spindle {k}\'s motor, with a loop for the cluster\'s turn and the spindle\'s slide',
                       900.0, tol=150.0)
            elif what == 'CAM3':
                ln.run('arm', 'TB-HSG', 'along the housing\'s top to the 3D camera', 550.0, tol=100.0)
            else:
                ln.run('arm', 'TB-HSG', 'inside the head, through the cluster\'s centre tube with a loop for its turn, to the axis camera',
                       1000.0, tol=150.0)
        ln = m.cable(f'TB-{tag}FTC', f'{tag} force sensor cable, EtherCAT and 24 V', 'network', 7.0, 'hybrid EtherCAT, torsion rated, PUR',
                     'the bus coupler in the head drive box', 'the force and torque sensor (TB-FTS)', 'HANG', bend_fixed=28.0, bend_moving=70.0,
                     tail_a=600.0, tail_b=300.0, tails=f'{HDB_TAIL}; {DEV_TAIL}')
        ln.run('arm', 'TB-AL4', 'out of the drive box, inside the forearm and through the hollow wrist to the sensor under the flange', wrist + 100.0,
               tol=200.0, moving=True, bend=70.0)
        for what, name, to, mm in (('HCL', 'cluster drive cable', 'the cluster motor (TB-CLM)', 500.0),
                                   ('HSC', 'scroll drive cable', 'the scroll gearmotor (TB-SCM), with a loop for the cluster\'s turn', 900.0),
                                   ('HGR', 'grip drive cable', 'the grip slide\'s motor (TB-GSM)', 500.0),
                                   ('HCM', 'clamp drive cable', 'the clamp motor (TB-CMT), with a loop for the grip slide', 1100.0),
                                   ('HR1', 'left roller drive cable', 'the left roller\'s gearmotor (TB-RGM), with loops for the slide and the clamp', 1300.0),
                                   ('HR2', 'right roller drive cable', 'the right roller\'s gearmotor (TB-RGM), with loops for the slide and the clamp', 1300.0),
                                   ('HCY', 'cover cylinders\' bus cable', 'the 4 cup cylinders (TB-CYL), in a chain from one to the next', 1700.0),
                                   ('HLR', 'light ring cable', 'the light ring (TB-LED)', 700.0),
                                   ('HFG', 'finger slide cable', 'the finger slide (TB-FGA), up the hanger', 800.0),
                                   ('HTP', 'pressure sensor reader cable', 'the tyre pressure sensor reader (TB-TPR), up the hanger', 700.0)):
            ln = m.cable(f'TB-{tag}{what}', f'{tag} {name}, hybrid', 'hybrid', 6.0, 'servo or 24 V hybrid, high flex, PUR', 'the head\'s junction box (TB-HJB)',
                         to, 'FINGER' if what in ('HFG', 'HTP') else 'HEAD', bend_fixed=24.0, bend_moving=45.0, tail_a=200.0, tail_b=200.0,
                         tails='about 0.2 m at each end')
            ln.run('arm', 'TB-HSG', f'inside the head to {to.split(",")[0]}', mm, tol=0.15 * mm)
        for k in range(1, 5):
            ln = m.cable(f'TB-{tag}HV{k}', f'{tag} vacuum tube to cup {k}, 6 x 4 PU', 'air', 6.0, 'PU tube 6 x 4, vacuum rated',
                         'its valve in the head\'s junction box', f'cup {k} (TB-CUP), through its hollow rod', 'COVER', bend_fixed=25.0, bend_moving=25.0,
                         tail_a=100.0, tail_b=100.0, tails='the push-in fittings take its ends')
            ln.run('arm', 'TB-HSG', 'inside the head to the cup rod\'s rear end, with a coil for the rod\'s 300 mm stroke, and through the rod', 1200.0,
                   tol=150.0)
    # ── 4. the walls, the tool stations and the safety devices ─────────────────────────────────────────────────────
    W, S = C['wall'], C['tools']
    for tag in ('W', 'E'):
        word = 'west' if tag == 'W' else 'east'
        cdid = f'TB-CW{tag}'
        ln = L(f'TB-WLB{tag}', f'{word.capitalize()} wall bus cable, EtherCAT and 24 V', 'hybrid', 8.0, 'EtherCAT + 2 x 1.5 mm2, PUR',
               'the bay cabinet\'s EtherCAT junction', f'the {word} wall\'s junction box (TB-WJB)', 'WALL', 32.0, 32.0)
        ln.run('site', 'TB-BCB', 'inside the bay cabinet to its gland plate', 1200.0, tol=300.0)
        ln.run('duct', 'TB-PTL', 'down into the pit and out of its wall', pit_s(WALL_BOX[0], LV_A) if tag == 'W' else pit_e(6050.0, LV_D), tol=150.0)
        ln.run('conduit', cdid, 'in its conduit under the floor, up into the wall\'s junction box', cd(cdid), bend=cb(cdid))
        for k, zio in enumerate((3220.0, 1380.0, -460.0)):
            ln = m.cable(f'TB-WM{tag}{k + 1}', f'{word.capitalize()} wall IO-Link master {k + 1} cable, EtherCAT and 24 V', 'hybrid', 8.0,
                         'EtherCAT + 2 x 1.5 mm2, PUR, M12 at the master', f'the {word} wall\'s junction box (TB-WJB)' if k == 0 else
                         f'the {word} wall\'s IO-Link master {k} (TB-WIO)', f'the {word} wall\'s IO-Link master {k + 1} (TB-WIO)', 'WALL',
                         bend_fixed=32.0, bend_moving=32.0, tail_a=300.0, tail_b=0.0, tails=f'{DEV_TAIL}; a moulded M12 at the master')
            ln.run('arm', 'TB-WBR', 'along the wall\'s back rails, clipped, and up its upright to the master',
                   (abs(WALL_BOX[1] - zio) + 1700.0) if k == 0 else 1840.0 + 400.0, tol=200.0)
        ln = m.cable(f'TB-TQC{tag}', f'{word.capitalize()} torque check cable, EtherCAT and 24 V', 'hybrid', 8.0, 'EtherCAT + 2 x 1.5 mm2, PUR',
                     f'the {word} wall\'s junction box (TB-WJB)', f'the {word} torque check amplifier (TB-TQA)', 'TOOLS', bend_fixed=32.0, bend_moving=32.0,
                     tail_a=300.0, tail_b=300.0, tails=f'{DEV_TAIL}, at each end')
        ln.run('arm', 'TB-TSK', 'along the floor in a surface duct to the socket post and up inside it to the amplifier',
               abs(S['z'] * M - WALL_BOX[1]) + 400.0 + S['ringY'][2] * M, tol=200.0)
        for k in range(1, 6):
            ln = m.cable(f'TB-TQ{tag}{k}', f'{word.capitalize()} torque sensor {k} cable', 'control', 5.0, 'the sensor\'s own cable, shielded',
                         f'the {word} torque check amplifier (TB-TQA)', f'torque check stub {k} (TB-TQS)', 'TOOLS', bend_fixed=25.0, bend_moving=25.0,
                         tail_a=0.0, tail_b=0.0, tails='moulded connectors at both ends')
            ln.run('arm', 'TB-TSK', 'through the post\'s wall behind the ring plate to the sensor', 350.0, tol=80.0)
        for tier in (0, 1):
            for c in range(W['cols']):
                zc = (c - (W['cols'] - 1) / 2) * W['pitch'] * M
                zio = min((3220.0, 1380.0, -460.0), key=lambda z: abs(z - zc)) if c >= 2 else -460.0
                ln = m.cable(f'TB-WS{tag}{tier}{c}', f'{word.capitalize()} wheel sensor cable, {"floor" if tier == 0 else "upper"} tier, column {c + 1}, M12 4 pin',
                             'control', 5.0, 'PUR, M12 A-coded at both ends', f'a {word} wall IO-Link master (TB-WIO)',
                             f'the wheel sensor (TB-WSN) of that cell', 'WALL', bend_fixed=25.0, bend_moving=25.0, tail_a=0.0, tail_b=0.0,
                             tails='moulded M12 connectors at both ends')
                ln.run('arm', 'TB-WBR', 'down the upright from the master and along the back rails, clipped, to the sensor',
                       abs(zc - zio) + (1200.0 if tier == 0 else 300.0) + 300.0, tol=150.0)
        for k, dz in enumerate((-S['nestDz'] * M, S['nestDz'] * M)):
            ln = m.cable(f'TB-NS{tag}{k + 1}', f'{word.capitalize()} cover nest {k + 1} sensor cable, M12 4 pin', 'control', 5.0, 'PUR, M12 A-coded at both ends',
                         f'the {word} wall\'s north IO-Link master (TB-WIO)', f'the cover sensor (TB-NSS) of that nest', 'TOOLS', bend_fixed=25.0,
                         bend_moving=25.0, tail_a=0.0, tail_b=0.0, tails='moulded M12 connectors at both ends')
            ln.run('arm', 'TB-NST', 'down the upright, along the floor in the surface duct and up the nest\'s stand to the sensor',
                   1600.0 + abs(S['z'] * M + dz - 3220.0) + 1100.0, tol=200.0)
    for tag, cdid, run in (('1', 'TB-CS1', pit_s(3900.0, LV_A)), ('2', 'TB-CS2', pit_e(SCANNERS[1][1], LV_D))):
        ln = L(f'TB-SC{tag}C', f'Safety scanner {tag} cable, 8 pin and Ethernet', 'safety', 8.0, 'PUR, M12 8 pin + M12 D-coded Ethernet',
               'the safety controller in the bay cabinet', f'safety scanner {tag} (TB-SCN)', 'SAFETY', 32.0, 32.0)
        ln.run('site', 'TB-BCB', 'inside the bay cabinet to its gland plate', 1500.0, tol=300.0)
        ln.run('duct', 'TB-PTL', 'down into the pit and out of its wall', run, tol=150.0)
        ln.run('conduit', cdid, 'in its conduit under the slab, up into the scanner\'s pedestal', cd(cdid), bend=cb(cdid))
        ln.run('duct', 'TB-SCP', 'up inside the pedestal to the scanner', 300.0, tol=50.0)
    ln = L('TB-ESSC', 'South emergency stop cable, 4 x 18 AWG', 'safety', 7.0, 'PUR, 600 V', 'the safety controller in the bay cabinet',
           'the south emergency stop (TB-ESB)', 'SAFETY', 28.0, 28.0)
    ln.run('site', 'TB-BCB', 'inside the bay cabinet to its gland plate', 1500.0, tol=300.0)
    ln.run('duct', 'TB-PTL', 'down into the pit and out of its south wall', pit_s(3800.0, LV_A), tol=150.0)
    ln.run('conduit', 'TB-CES', 'in its conduit under the slab, up into the emergency stop post', cd('TB-CES'), bend=cb('TB-CES'))
    ln.run('duct', 'TB-ESP', 'up inside the post to the button', 1150.0, tol=50.0)
    ln = m.cable('TB-TNPC', 'Pull cord in the turn stand\'s conduit', 'control', 4.0, 'polypropylene pull cord, for stage 2\'s cables',
                 'the bay\'s cable pit', 'the turn stand\'s recess (TB-TNP)', 'TURN', bend_fixed=10.0, bend_moving=10.0, tail_a=500.0, tail_b=500.0,
                 tails='0.5 m tied off at each end')
    ln.run('conduit', 'TB-CTN', 'in the conduit cast in the slab, from the pit to the recess', cd('TB-CTN'), bend=cb('TB-CTN'))
    tb._conduit_fill(m)


def _items(m: Model, node_name: str) -> list:
    for node in m.root.walk():
        if node.name == node_name:
            return node.items
    return []
