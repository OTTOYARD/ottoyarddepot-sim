/**
 * OTTO-TIRE v2: two robot arms and a wheel wall (docs/OTTO-TIRE-V2-DESIGN.md).
 *
 * Chase, 2026-12-03: "when tires are taken off of the vehicle, there's no way to return them to a rack. There's also no
 * rack or storage with tires on them for robotic arms to select tires ... we need actual arms instead of a full apparatus
 * or arch". And 2026-12-04: "Stage 1 then stage 2, go build the CAD".
 *
 * WHAT IS IN A BAY (drawn by cad/otto_cad/robots/tire_cell.py from these numbers):
 *   1. THE LIFT. v1's in-ground twin-post lift, unchanged (tireSpec.LIFT).
 *   2. TWO ARMS, one each side of the car. Each is a 6-axis industrial arm of the 210 kg, 2.65 m class (a bought item,
 *      drawn as its envelope) on a carriage that runs on a track in the floor along the bay.
 *   3. THE WHEEL HEAD. v1's head (tireSpec.HEAD), hung under the arm's flange through a 6-axis force sensor, with a top
 *      finger added (the 2 rollers and the finger hold the tyre at 3 points) and a tyre pressure sensor reader.
 *   4. THE WHEEL WALL on each side wall: 7 columns by 2 tiers of cradles, 14 wheels a side, 28 a bay. The floor tier
 *      takes the wheels that come off a car. The upper tier holds new wheels, and 1 cell where a wheel waits in a rotation.
 *   5. THE TOOL STATION on each side, north of the wall: 2 cover nests, the second socket set, a torque check ring and a
 *      reject tray.
 *   6. STAGE 2's RECESS. A covered pan in the floor on the centre line, north of the car, with its duct: the turn stand
 *      that swaps wheels from side to side bolts into it later (docs/OTTO-TIRE-V2-DESIGN.md, 11.4).
 *
 * FRAME: the bay's, as tireSpec.ts: origin at the lift mark on the floor, +Y up, +X WEST, +Z NORTH (the exit). Metres,
 * radians. The WEST arm is 'W' (its side +X), the EAST arm 'E'. The east side is the west side turned a half turn about
 * the bay's vertical axis for the arm, and mirrored for where things stand (both tool stations are at the north end).
 */
import { HEAD } from './tireSpec';

const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;

// ═══════════════════════════════════════════════════════════════════════════════ THE ARM ═══
/**
 * The arm's class dimensions (ASSUMPTION: a 210 kg, 2.65 m six-axis arm; cad/SOURCES.md). In the arm's own frame: origin
 * on J1's axis at the base plate, +y up, +x where the arm points with J1 at 0.
 *   J1 turns about +y.                         J2 is at (a1, d1), its axis -z: + leans the upper arm forward from upright.
 *   J3 is a2 up the upper arm, its axis -z: + pitches the forearm down.   The forearm's axis is a3 above J3.
 *   J4 turns about the forearm's axis.         J5 is d4 along it (the wrist centre), its axis -z.
 *   J6 turns about the tool axis; the flange is d6 past the wrist centre.
 */
export const ARM = {
  a1: 0.312, d1: 0.670, a2: 1.075, a3: 0.225, d4: 1.280, d6: 0.215,
  /** rated payload (kg) and the wrist's rated moments at J5 and J6 (N m): the class */
  payloadKg: 210, j5Nm: 1360, j6Nm: 735,
  /** the arm's mass, kg (class) */
  massKg: 1090,
  /** joint limits, rad, in the conventions above (the class's ranges; ASSUMPTION) */
  limits: [
    [-3.2289, 3.2289],     // J1: +/- 185 degrees
    [-1.0472, 1.3265],     // J2: 60 back, 76 forward
    [-1.3963, 2.3562],     // J3: the forearm 80 up to 135 down from square to the upper arm
    [-6.2831, 6.2831],     // J4
    [-2.1817, 2.1817],     // J5: +/- 125 degrees
    [-6.2831, 6.2831],     // J6
  ] as readonly (readonly [number, number])[],
} as const;

/** The straight line from J3 to the wrist centre, and its angle above the forearm's axis line through J3. */
export const FOREARM = r4(Math.hypot(ARM.a3, ARM.d4));

// ═════════════════════════════════════════════════════════════════════════════ THE TRACK ═══
/**
 * Each arm's track: a bed in a pit in the floor along the bay, covered flush except for the carriage's slot, so a person
 * walks over it and nothing stands in the walkway. The carriage's deck (the arm's base plate) is `deckY` above the floor.
 */
export const TRACK = {
  /** the track's centreline from the drive line. Its 2 rails are 0.80 m apart, 0.40 each side of it. */
  x: 2.70,
  /** the carriage's travel along the bay (TB_TRACK_W / TB_TRACK_E: the arm's J1 axis, Z) and where it waits for a car */
  travelFrom: -4.00, travelTo: 4.00, park: 3.20,
  /** the pit: its depth, its half width, and its ends (Z) */
  pitDepth: 0.33, pitHalfW: 0.50, pitFrom: -4.75, pitTo: 4.75,
  /** the carriage deck above the floor: the arm's base plate */
  deckY: 0.12,
  /** the carriage plate's half length along the track and half width */
  carriageHalfL: 0.55, carriageHalfW: 0.45,
  /**
   * A carriage stands this far SOUTH of the wheel, cell or tool it works at. The arm then reaches the car and the wall
   * from one place: J1 turns from about 40 degrees (the car) to about 120 (the wall), never through its 180.
   */
  off: 1.20,
  /** travel speed (class, ASSUMPTION): a floor track for an arm of this size */
  mps: 1.5,
} as const;

// ═══════════════════════════════════════════════════════════════════════════ HOW THE HEAD HANGS ═══
/**
 * The head hangs under the arm's flange, as v1's hangs under its tilt axis: with the head level the flange's axis is
 * vertical, `back` behind the head's front (tireSpec.HEAD.tiltX) and the flange's face is `up` above the spindles' axis.
 * J6 turns the head about the vertical (to the car or to the wall, and the wheel's toe); J4 and J5 set its camber.
 * `up` is the head's housing (0.185), the hanger (0.175) and the force sensor (0.045).
 */
export const HANG = { back: -HEAD.tiltX, up: 0.405, sensorT: 0.045, hangerH: 0.175 } as const;

/**
 * THE TOP FINGER (new on the v2 head): a pad on a slide over the head's axis that comes down onto the tyre's tread at its
 * top. With the 2 rollers below the wheel's centre it holds the tyre at 3 points, so a wheel cannot tip out of the grip
 * while the arm carries it. `from`/`to`: the pad's face above the head's axis (TB_FING_*), open and at the smallest tyre.
 * `padL`: the pad's length across the tread. It ends inside the narrowest fleet tyre's inner face (0.225 m wide), so the
 * finger never reaches behind a tyre into the wheel arch (cadYard.test.ts; it was 0.20 and passed that face by 0.10 m).
 */
export const FINGER = { to: 0.34, from: 0.43, padHalfW: 0.06, padL: 0.09 } as const;
/** The finger's position on a tyre of radius R (its pad on the tread). */
export const fingerFor = (R: number): number => Math.min(FINGER.from, Math.max(FINGER.to, R));

// ═════════════════════════════════════════════════════════════════════════════ THE WHEEL WALL ═══
/**
 * On each side wall. A wheel stands in its cell on 2 free rollers with its outer face to the bay, at `faceX`, whatever
 * its width; the back stop behind it is for the widest. Cells are `pitch` apart along the bay, centred on the lift mark.
 * Tier 0 (the floor tier): wheels that came off a car. A person rolls them out, and rolls new wheels in for the arm to
 * lift to tier 1 when no car is in the bay. Tier 1: new wheels in columns 0 to 5, and column 6 is the cell where a wheel
 * waits during a rotation.
 */
export const WALL = {
  cols: 7, pitch: 0.92,
  /** a racked tyre's outer face from the drive line: the partition (4.211) less the frame, the bumper and the widest tyre */
  faceX: 3.811,
  /** the lowest point of a tyre in each tier. The upper tier's floor (0.92) is 0.07 over the largest tyre in the floor tier. */
  tierBottom: [0.08, 1.00],
  /** the widest tyre the wall takes, and the largest radius */
  tyreWMax: 0.30, tyreRMax: 0.385,
  /** the back frame: its uprights' faces (|X|) and its top */
  frameX0: 4.115, frameX1: 4.195, top: 1.95,
  /** the upper tier's waiting cell */
  parkCol: 6,
} as const;
/** A cell's centre along the bay. */
export const cellZ = (col: number): number => r4((col - (WALL.cols - 1) / 2) * WALL.pitch);
/** A wheel's centre height in a tier, for a tyre of radius R. */
export const cellCentreY = (tier: 0 | 1, R: number): number => WALL.tierBottom[tier] + R;

// ═════════════════════════════════════════════════════════════════════════════ THE TOOL STATION ═══
/**
 * On each side, north of the wall, in line with it. Symmetric about its own middle (`z`): a cover nest at z - nestDz, the
 * socket post at z, a cover nest at z + nestDz.
 *   THE SOCKET POST: 3 rings of 5 places on a 114.3 mm pitch circle. Ring A takes the head's 21 mm set, ring B holds the
 *     17 mm set, ring C is the torque check: 5 hex stubs on torque transducers the spindles tighten against.
 *   THE COVER NESTS: a removed aero cover waits in one. 2 nests, so in a rotation each axle's cover has its own.
 *   THE REJECT TRAY on the post's foot, under the rings: a nut or bolt the head will not put back is dropped here.
 * `faceX` is the holders' mouths and the covers' outer faces (|X|).
 */
export const TOOLS = {
  z: 4.40, nestDz: 0.70, faceX: 3.65,
  /**
   * Each ring's height: A, B, C, 0.62 m apart, and the post stands beside them, not behind. A head at any ring has its
   * grip (0.20 to 0.36 under its axis) over the ring below and its top finger (0.43 to 0.48 over its axis, reaching past
   * the mouths) under the ring above.
   */
  ringY: [0.45, 1.07, 1.69], pcd: 0.1143, engage: 0.03, hexOnHead: 21,
  /** a cover's rim rests on 2 hooks whose tops are this high */
  seatY: 0.62,
} as const;

// ═════════════════════════════════════════════════════════════════════════ STAGE 2's RECESS ═══
/** The turn stand's pan in the floor, on the centre line north of the car: its centre (Z), radius and depth. Covered
 *  flush in stage 1. No car's tyre crosses it: the narrowest fleet car's tyres pass 0.63 m from the centre line. */
export const TURN_STAND = { z: 3.60, r: 0.55, depth: 0.25 } as const;

// ═════════════════════════════════════════════════════════════════════════════ THE CABINETS ═══
/**
 * Against the NORTH wall. West of the exit door: the bay's control cabinet and the lift's power unit, as v1's. East of
 * the door: the 2 arms' controller cabinets (bought with the arms), side by side. `x`: each one's middle (signed X).
 */
export const CABINETS = {
  bay: { x: 3.70, w: 0.80, d: 0.50, h: 2.00 },
  hpu: { x: 2.96, w: 0.46, d: 0.44, h: 1.15 },
  armW: { x: -3.05, w: 0.72, d: 0.56, h: 1.10 },
  armE: { x: -3.81, w: 0.72, d: 0.56, h: 1.10 },
} as const;

// ═════════════════════════════════════════════════════════════════════
/**
 * What the site plan needs that is not above: where each arm's head hangs at home, and the floor's small standing parts
 * (structurePlan.tireBaySolids; robotics/cadYard.test.ts holds the CAD inside the plan's rectangles).
 *   `armPark`: the parked arm's reach about its track's centreline, toward the drive line (`in`) and the wall (`out`),
 *     and along the bay south and north of the park (the carriage, the base and the folded links).
 *   `headPark`: the parked head's box: |X| from..to, and Z from..to. It hangs north of the arm, turned to the drive line.
 *   `toolHalfZ`, `toolX0`: the tool station's extent each way from its middle, and its face toward the drive line.
 *   `wallX0`, `wallHalfZ`: the wheel wall's face toward the drive line and its half length.
 */
export const PLAN = {
  armPark: { in: 0.72, out: 0.46, south: 0.58, north: 0.60 },
  headPark: { x0: 1.68, x1: 2.75, z0: 3.60, z1: 5.00 },
  toolX0: 3.54, toolHalfZ: 0.86,
  wallX0: 3.74, wallHalfZ: 3.30,
  /** each wall's junction box on the floor, the 2 safety scanners' pedestals, the south emergency stop's post */
  wallBox: { x: 4.00, z: 3.44, half: 0.07 },
  scanners: [{ x: 3.95, z: -6.60 }, { x: -4.00, z: 6.15 }],
  scannerHalf: 0.09,
  estopPost: { x: 3.60, z: -6.50, half: 0.10 },
} as const;
