import {
  generateStallsV2, ARRIVAL_ARCH, EXIT_ARCH, WASH_BAY_XS, SERVICE_BAY_XS, BAY_STALL_Y, CANOPIES,
  WEST_AISLE_X, EAST_AISLE_X, TEMP_LANE_X, N1_LANE_Y, SOUTH_LANE_Y,
} from '@/lib/sitePlan';
import { hallRect } from '@/lib/structurePlan';

/**
 * THE STATION CAMERAS (Chase, 2026-12-10): "instead of generic camera angles within the simulator, there should be 1-3
 * overhead/hero shots and then all other angles need to be specific shots of service stations and vehicles and stalls.
 * Then, i need one angle that when selected it pans between all camera stations with activities and services
 * mid-operation, and toggles every 1.5-2 seconds. This will be great for social media and content."
 *
 * A shot here is a SLOW MOVE about a focus point: where the lens starts and ends, each as an orbit (compass yaw from the
 * focus, pitch above level, distance), played over the shot's length. Each station has its recipe, written in its
 * subject's own frame (along the car, out to its port flank, up), so one recipe frames every charger, bay or stall of
 * its kind, on either canopy column, wherever the layout puts it. The tour (CameraTour.tsx) picks the stations that
 * are working right now and cuts between them; the station presets (cameraPresets.ts) frame the busiest one of a kind.
 *
 * A VIEW choice only: this reads the roster, the stalls and the live poses, and writes nothing but the camera.
 *
 * Frames (coordUtils.ts): the PLAN is x east, y SOUTH; the WORLD is x = 150 - plan x (east = -X), z = 110 - plan y
 * (north = +Z), y up, 1:1 with plan units. A plan heading θ is radians from east toward south (poseStore); a car at θ
 * faces compass bearing θ° + 90.
 */

export type V3 = [number, number, number];

/** Every station a camera frames, in the order the tour plays them (a story: a car arrives, is served, and leaves). */
export const STATION_KINDS = [
  'arrival', 'chargeArm', 'dcfcHall', 'cleanArm', 'l2', 'wash', 'service', 'bayExit', 'staging', 'car', 'exit',
] as const;
export type StationKind = (typeof STATION_KINDS)[number];

/** An orbit about the focus: the lens stands at compass `yaw` from it (0 = north, 90 = east), `pitch` degrees above
 *  level, `dist` plan units away. */
export interface Orbit { yaw: number; pitch: number; dist: number }

/** One shot: a focus and the lens's move about it, from `from` to `to` over the shot. */
export interface Shot {
  kind: StationKind | 'overview';
  /** What the shot shows, for the tour's caption (viewer copy: ASD-STE100 labels). */
  label: string;
  focus: V3;
  from: Orbit;
  to: Orbit;
  /** A car the focus rides with (the car shot): its id. The focus and yaws are then in that car's frame, re-read every
   *  frame from its live pose (see `rideShot`). */
  ride?: { id: string; along: number; up: number; relFrom: number; relTo: number };
}

// ── frames ──────────────────────────────────────────────────────────────────

const RAD = Math.PI / 180;

/** Plan point and height to the world. */
export function planToWorld(x: number, y: number, h: number): V3 {
  return [150 - x, h, 110 - y];
}

/** The compass bearing (degrees, 0 = north, 90 = east) a car at plan heading θ faces. */
export function bearingOfHeading(heading: number): number {
  return norm360(heading / RAD + 90);
}

/** The plan heading of a car facing compass `bearing` (a stall's declared angle). */
export function headingOfBearing(bearing: number): number {
  return (bearing - 90) * RAD;
}

function norm360(d: number): number {
  return ((d % 360) + 360) % 360;
}

/**
 * A point in a car's frame, in plan coordinates: `along` toward its nose, `left` out to its left (the charge-port
 * flank on every charger, depotPlacement.towardFor), from the car's centre at plan (x, y) facing plan heading θ.
 */
export function carFramePoint(x: number, y: number, heading: number, along: number, left: number): { x: number; y: number } {
  const fx = Math.cos(heading), fy = Math.sin(heading);
  // the car's left in the y-down plan: a car facing north (0, -1) has its left to the west (-1, 0)
  const lx = fy, ly = -fx;
  return { x: x + fx * along + lx * left, y: y + fy * along + ly * left };
}

/** Compass yaw from the focus for a lens at relative angle `rel` about a car facing `bearing`: 0 is ahead of its nose,
 *  90 off its left flank, 180 behind it, -90 off its right flank. */
export function yawAboutCar(bearing: number, rel: number): number {
  return norm360(bearing - rel);
}

/** Where the lens stands for an orbit about `focus`. */
export function lensOf(focus: V3, o: Orbit): V3 {
  const yaw = o.yaw * RAD, pitch = o.pitch * RAD;
  const flat = o.dist * Math.cos(pitch);
  // compass yaw: east = -X, north = +Z
  return [focus[0] - Math.sin(yaw) * flat, focus[1] + o.dist * Math.sin(pitch), focus[2] + Math.cos(yaw) * flat];
}

/** The orbit that puts the lens at `position`, looking at `target` (to give a fixed preset a move). */
export function orbitOf(position: V3, target: V3): Orbit {
  const dx = position[0] - target[0], dy = position[1] - target[1], dz = position[2] - target[2];
  const dist = Math.hypot(dx, dy, dz);
  return { yaw: norm360(Math.atan2(-dx, dz) / RAD), pitch: Math.asin(dy / dist) / RAD, dist };
}

/** The shortest signed turn from yaw `a` to yaw `b`, degrees. */
function turn(a: number, b: number): number {
  return ((b - a + 540) % 360) - 180;
}

/** The orbit `t` (0..1) of the way through a move: the yaw takes the short way round. */
export function orbitAt(from: Orbit, to: Orbit, t: number): Orbit {
  return {
    yaw: norm360(from.yaw + turn(from.yaw, to.yaw) * t),
    pitch: from.pitch + (to.pitch - from.pitch) * t,
    dist: from.dist + (to.dist - from.dist) * t,
  };
}

/** A shot's pace: nearly steady, eased only at its ends, so a 2 s shot never looks still. */
export function shotEase(t: number): number {
  const u = Math.min(Math.max(t, 0), 1);
  return u * 0.75 + u * u * (3 - 2 * u) * 0.25;
}

/** The lens and target `t` of the way through a fixed-focus shot. */
export function shotPose(s: Shot, t: number): { position: V3; target: V3 } {
  return { position: lensOf(s.focus, orbitAt(s.from, s.to, shotEase(t))), target: [...s.focus] as V3 };
}

/** The lens and target for a shot that rides a car, from that car's live pose (plan x, y, heading). */
export function rideShot(s: Shot, pose: { x: number; y: number; heading: number }, t: number): { position: V3; target: V3 } {
  const r = s.ride!;
  const f = carFramePoint(pose.x, pose.y, pose.heading, r.along, 0);
  const focus = planToWorld(f.x, f.y, r.up);
  const bearing = bearingOfHeading(pose.heading);
  const e = shotEase(t);
  const o = orbitAt(
    { ...s.from, yaw: yawAboutCar(bearing, r.relFrom) },
    { ...s.to, yaw: yawAboutCar(bearing, r.relTo) },
    e,
  );
  return { position: lensOf(focus, o), target: focus };
}

// ── the recipes ─────────────────────────────────────────────────────────────

/** What a station's machine is doing now (robotAtWork.ts): moving, holding still on its car, or at home. */
export type RobotState = 'moving' | 'holding' | 'idle';

/** A subject in a stall or on the road: its plan centre, the way it faces, and what to call it. */
export interface Subject {
  x: number; y: number; heading: number; stallId?: string; carId?: string; label?: string;
  /** the station's machine, when the motion driver has a session for it (the tour shows a moving one first) */
  robot?: RobotState;
  /** a charger car's inlet, plan units along it from its centre (+ toward the nose): where its charge arm works */
  portAlong?: number;
}

/**
 * A move about a car in its own frame: the focus `along` / `left` / `up` of its centre, the lens from relative angle
 * `relFrom` to `relTo` (0 ahead, 90 off the left flank, 180 behind), at `pitch`, from `distFrom` to `distTo`.
 */
function aboutCar(
  kind: StationKind, label: string, s: Subject,
  focus: { along: number; left: number; up: number },
  move: { relFrom: number; relTo: number; pitchFrom: number; pitchTo?: number; distFrom: number; distTo: number },
): Shot {
  const p = carFramePoint(s.x, s.y, s.heading, focus.along, focus.left);
  const bearing = bearingOfHeading(s.heading);
  return {
    kind, label,
    focus: planToWorld(p.x, p.y, focus.up),
    from: { yaw: yawAboutCar(bearing, move.relFrom), pitch: move.pitchFrom, dist: move.distFrom },
    to: { yaw: yawAboutCar(bearing, move.relTo), pitch: move.pitchTo ?? move.pitchFrom, dist: move.distTo },
  };
}

/** A move about a fixed plan point: compass yaws. */
function aboutPoint(
  kind: StationKind, label: string, x: number, y: number, up: number,
  move: { yawFrom: number; yawTo: number; pitchFrom: number; pitchTo?: number; distFrom: number; distTo: number },
): Shot {
  return {
    kind, label,
    focus: planToWorld(x, y, up),
    from: { yaw: move.yawFrom, pitch: move.pitchFrom, dist: move.distFrom },
    to: { yaw: move.yawTo, pitch: move.pitchTo ?? move.pitchFrom, dist: move.distTo },
  };
}

/** How many angles each station has: the tour takes the next one on each visit, so a station is never shot the same
 *  way twice running. */
export const ANGLES: Record<StationKind, number> = {
  arrival: 2, chargeArm: 2, dcfcHall: 1, cleanArm: 2, l2: 2, wash: 2, service: 2, bayExit: 1, staging: 2, car: 2, exit: 2,
};

/**
 * The shot of one station, at angle `angle` (taken modulo ANGLES[kind]). `s` is the subject: the parked car (or the
 * stall's own pose when none is there) for a charger, bay or staging stall, the moving car for `car`. The arches, the
 * charging hall and the bays' rear apron are fixed places, so they take no subject.
 */
export function stationShot(kind: StationKind, angle: number, s?: Subject): Shot {
  const a = ((angle % ANGLES[kind]) + ANGLES[kind]) % ANGLES[kind];
  const stall = s?.stallId ?? '';
  switch (kind) {
    case 'arrival':
      // the inspection arch over the inbound lane (sitePlan.ARRIVAL_ARCH): cars come north through it, toward the lens
      return a === 0
        ? aboutPoint(kind, 'Arrival arch', ARRIVAL_ARCH.cx, ARRIVAL_ARCH.cy + 1, 3.2,
          { yawFrom: 338, yawTo: 350, pitchFrom: 15, distFrom: 21, distTo: 17.5 })
        // from the gate side, over the inbound lane: cars drive in under the lens and on through the arch
        : aboutPoint(kind, 'Arrival arch', ARRIVAL_ARCH.cx, ARRIVAL_ARCH.cy - 2, 3.0,
          { yawFrom: 196, yawTo: 184, pitchFrom: 17, distFrom: 17, distTo: 14 });
    case 'exit':
      // the exit arch over the outbound lane (sitePlan.EXIT_ARCH): cars go south through it and out of the west gate
      return a === 0
        ? aboutPoint(kind, 'Exit arch', EXIT_ARCH.cx, EXIT_ARCH.cy + 1, 3.2,
          { yawFrom: 192, yawTo: 178, pitchFrom: 13, distFrom: 23, distTo: 19 })
        : aboutPoint(kind, 'Exit arch', EXIT_ARCH.cx, EXIT_ARCH.cy - 1, 3.0,
          { yawFrom: 20, yawTo: 8, pitchFrom: 16, distFrom: 19, distTo: 16 });
    case 'chargeArm': {
      const sub = s ?? defaultSubject('dcfc');
      const label = `OTTO-CHARGE ARM · ${sub.stallId ?? ''}`.replace(/ · $/, '');
      // THE ARM SQUARE IN FRAME (Chase, 2026-12-11: "focuses more clearly on the robotic station and arms squarely in
      // the view"). The arm rides its rail to the car's inlet, which sits anywhere from 4.5u behind the car's centre (a
      // Model Y) to 2.5u ahead of it (an I-PACE): so the focus is the arm itself, at the inlet's station along the car,
      // half way out from the flank (2u) to the pedestal (5.9u), at its elbow's height. The lens looks back along the
      // car's port flank from ahead of it: the arm's reach, pedestal to port, lies square across the frame. From
      // behind, the lens stood outside the west wall on every west-column stall (the hall is 10u deep behind a car).
      const focus = { along: armStation(sub), left: 3.9, up: 2.3 };
      return insideHall(a === 0
        ? aboutCar(kind, label, sub, focus, { relFrom: 2, relTo: 18, pitchFrom: 26, pitchTo: 24, distFrom: 10, distTo: 9 })
        // from above the port flank's front quarter, under the roof, looking down onto the whole arm and the port.
        // Steeper than RoofXray's 40 degrees all through, so the roofs in frame show the same whatever shot came before.
        : aboutCar(kind, label, sub, { ...focus, up: 2.0 },
          { relFrom: 12, relTo: 28, pitchFrom: 50, pitchTo: 53, distFrom: 9.5, distTo: 8.6 }), sub);
    }
    case 'cleanArm': {
      const sub = s ?? defaultSubject('dcfc');
      const label = `OTTO-CLEAN ARM · ${sub.stallId ?? stall}`.replace(/ · $/, '');
      // The clean arm hangs from the canopy over the car (J1 7.3u up, just ahead of the car's centre) and reaches down
      // into it through the doors on both flanks: the focus is the arm's middle, 4.2u up, so the whole arm, its mast and
      // the car's open doors are in frame. Both views stay under the roof steel (a lens over the roof looked down
      // through the purlins), and steeper than RoofXray's 40 degrees all through: from off the port front quarter, with
      // the charge arm in frame too, and from off the right front.
      return insideHall(a === 0
        ? aboutCar(kind, label, sub, { along: 0.4, left: 0.6, up: 4.2 },
          { relFrom: 28, relTo: 48, pitchFrom: 42, pitchTo: 44, distFrom: 10.5, distTo: 9.5 })
        : aboutCar(kind, label, sub, { along: 0.4, left: 0, up: 4.2 },
          { relFrom: -32, relTo: -12, pitchFrom: 44, pitchTo: 46, distFrom: 11, distTo: 10 }), sub);
    }
    case 'dcfcHall':
      // canopy A's hall from inside its south end, looking north up the hall under the roof
      return { kind, label: 'Fast charger hall', focus: [82.5, 5, 30], ...hallMove };
    case 'l2': {
      const sub = s ?? defaultSubject('l2');
      const label = `Standard charger · ${sub.stallId ?? ''}`.replace(/ · $/, '');
      // the post stands beside the car's front quarter on its port flank
      return a === 0
        ? aboutCar(kind, label, sub, { along: 2.4, left: 2.4, up: 1.4 },
          { relFrom: 38, relTo: 58, pitchFrom: 16, distFrom: 11, distTo: 9.3 })
        : aboutCar(kind, label, sub, { along: 0.5, left: 1.5, up: 1.3 },
          { relFrom: 136, relTo: 120, pitchFrom: 22, distFrom: 9, distTo: 8.1 });
    }
    case 'wash':
    case 'service': {
      const sub = s ?? defaultSubject(kind);
      const label = kind === 'wash'
        ? `OTTO-WASH · Wash bay ${bayNumber(sub.x, WASH_BAY_XS)}`
        : `OTTO-TIRE · Service bay ${bayNumber(sub.x, SERVICE_BAY_XS)}`;
      // The wash machine sweeps the bay from 9.7u ahead of the car's centre to 14u behind it, up to 7.6u high, and the
      // detail arms dock 10.9u ahead of it, 4.4u each side (washSpec): so the lens stands high at the bay's north end,
      // ahead of the machine's travel and between the docks, looking back down the car. A service bay is the same
      // shell, its wheel machines at the sides. The second angle: a wash bay from its rear apron, through the open
      // north door, the whole bay and its machine in the frame; a service bay from above the roof, looking down
      // through it (RoofXray) onto the car between its two wheel walls.
      // The tire machine's two arms work at the wheels from tracks 5.6u out on each side, their carriages 2.5u behind
      // the wheel they serve: a service bay's focus is 1.5u behind the car's centre, so both arms at either axle sit
      // square in the frame (centred on the car, they stood in its top corners).
      if (a === 0) {
        return kind === 'wash'
          ? aboutCar(kind, label, sub, { along: 0, left: 0, up: 1.8 },
            { relFrom: 9, relTo: -9, pitchFrom: 26, distFrom: 14, distTo: 12.5 })
          : aboutCar(kind, label, sub, { along: -1.5, left: 0, up: 1.6 },
            { relFrom: 9, relTo: -9, pitchFrom: 29, distFrom: 15, distTo: 13.5 });
      }
      return kind === 'wash'
        ? aboutCar(kind, label, sub, { along: 0, left: 0, up: 2.2 },
          { relFrom: 8, relTo: -6, pitchFrom: 11, distFrom: 20, distTo: 17 })
        : aboutCar(kind, label, sub, { along: -1.2, left: 0, up: 1.4 },
          { relFrom: 150, relTo: 128, pitchFrom: 64, distFrom: 22, distTo: 19 });
    }
    case 'bayExit':
      // the bays' rear doors from the north edge of the lot: cars pull through and out onto the rear apron (the old 'Rear')
      return { kind, label: 'Bay exit', focus: [-10, 4, 70], ...bayExitMove };
    case 'staging': {
      const sub = s ?? defaultSubject('staging');
      // A staging car parks nose-in, its tail to the aisle it backs out into (TwinMotionDriver.parkedHeading), so the
      // lens stands behind it, over the aisle: the open side.
      return a === 0
        ? aboutCar(kind, 'Staging', sub, { along: -0.5, left: 0, up: 1.4 },
          { relFrom: 152, relTo: 130, pitchFrom: 19, distFrom: 13, distTo: 11 })
        : aboutCar(kind, 'Staging', sub, { along: -0.5, left: 0, up: 1.4 },
          { relFrom: 208, relTo: 230, pitchFrom: 19, distFrom: 13, distTo: 11 });
    }
    case 'car': {
      const sub = s ?? { x: 160, y: 176.7, heading: Math.PI };
      const label = sub.label ? `Car · ${sub.label}` : 'Car';
      // A chase: behind the car and above it, closing in, the focus 6u ahead of its centre (1u past its nose), so the
      // car sits in the lower half of the frame and the road it drives into fills the rest. Chase, 2026-12-11: "zoom
      // out slightly there because the screen is captured too much by the back bumper" (the lens stood 2u off the
      // bumper, 1.5 m up: now 4.5-5.7u off it, 2.7-3.1 m up). `ride` re-reads the car's pose each frame.
      const relFrom = a === 0 ? 166 : 200, relTo = a === 0 ? 182 : 186;
      const shot = aboutCar(kind, label, sub, { along: CHASE_AHEAD, left: 0, up: CHASE_UP },
        { relFrom, relTo, pitchFrom: 17, pitchTo: 15, distFrom: 17.5, distTo: 16 });
      return sub.carId ? { ...shot, ride: { id: sub.carId, along: CHASE_AHEAD, up: CHASE_UP, relFrom, relTo } } : shot;
    }
  }
}

const hallMove = (() => {
  // Inside canopy A's hall at its south end, over the west strip between the wall (plan x 50) and the stalls, looking
  // north up the hall under the roof, with a slow push-in. The old 'Canopy' framing stood outside at plan x 39.5: its
  // dolly passed 1.5u from the west-edge light pole (placed 2026-12-04), and moved 6u east it crossed the west wall
  // mid-shot. stationShots.test.ts holds every lens off the poles and on one side of every hall wall.
  const focus: V3 = [82.5, 5, 30];
  return { from: orbitOf([96, 7.2, -54], focus), to: orbitOf([95, 6.8, -46], focus) };
})();
const bayExitMove = (() => {
  const o = orbitOf([-30, 12, 108], [-10, 4, 70]);
  return { from: { ...o, yaw: o.yaw + 4 }, to: { ...o, yaw: o.yaw - 4, dist: o.dist * 0.9 } };
})();

/** The car chase's focus: this far ahead of the car's centre, this high. */
const CHASE_AHEAD = 6;
const CHASE_UP = 1.4;

/** Where along a charger car its arm works, plan units from its centre: at the inlet (the generic band's middle, 0.75 m
 *  behind the centre, when the inlet is not known), within the arm's rail travel. */
function armStation(s: Subject): number {
  return Math.min(2.7, Math.max(-5.2, s.portAlong ?? -1.6));
}

/** How far inside its charging hall's walls a lens over a charger stall stands (stationShots.test holds 1.5u). */
export const HALL_MARGIN_U = 2;

/**
 * A charger stall's shot, pulled in until its lens stands HALL_MARGIN_U inside every wall of the stall's hall all through
 * the move (both ends of the move by one factor, so its angle and pace hold). An end stall's lens would otherwise stand
 * at, or through, the hall's end wall; every other stall's shot comes back as it went in.
 */
function insideHall(shot: Shot, s: Subject): Shot {
  const hall = CANOPIES.map(hallRect).find((h) => s.x > h.x0 && s.x < h.x1 && s.y > h.y0 && s.y < h.y1);
  if (!hall) return shot;
  const fits = (k: number) => [0, 0.25, 0.5, 0.75, 1].every((t) => {
    const lens = lensOf(shot.focus, orbitAt({ ...shot.from, dist: shot.from.dist * k }, { ...shot.to, dist: shot.to.dist * k }, shotEase(t)));
    const x = 150 - lens[0], y = 110 - lens[2];
    return Math.min(x - hall.x0, hall.x1 - x, y - hall.y0, hall.y1 - y) >= HALL_MARGIN_U;
  });
  for (let k = 1; k > 0.4; k -= 0.02) {
    if (fits(k)) return k === 1 ? shot : { ...shot, from: { ...shot.from, dist: shot.from.dist * k }, to: { ...shot.to, dist: shot.to.dist * k } };
  }
  return shot;
}

function bayNumber(x: number, xs: readonly number[]): number {
  let best = 0;
  xs.forEach((bx, i) => { if (Math.abs(bx - x) < Math.abs(xs[best] - x)) best = i; });
  return best + 1;
}

/**
 * The stall a station preset frames when nothing is working there (and the shot the tests hold): canopy A's DCFC-03,
 * canopy B's fourth standard charger, wash bay 2, service bay 1, and a stall in the west staging column. Facing as a car
 * parked there faces. Taken from the as-built layout (10 fast, 30 standard: chargerBuild.ts), the one build with a
 * standard charger on canopy B, so a fixed view never moves with the build; canopy A and the bays are the same in every
 * build.
 */
const DEFAULT_STALLS = { dcfc: 'DCFC-03', l2: 'L2-04', wash: 'WASH-02', service: 'SVC-01', staging: 'STAGE-12' } as const;
const AS_BUILT_STALLS = generateStallsV2(10, 30);

function defaultSubject(type: keyof typeof DEFAULT_STALLS): Subject {
  const st = AS_BUILT_STALLS.find((x) => x.id === DEFAULT_STALLS[type]);
  if (!st) {
    // the layout always has these; a bay's pose is its own if a build ever drops one
    const x = type === 'wash' ? WASH_BAY_XS[1] : SERVICE_BAY_XS[0];
    return { x, y: BAY_STALL_Y, heading: headingOfBearing(0) };
  }
  return { x: st.position.x, y: st.position.y, heading: stallHeading(st.type, st.position), stallId: st.id };
}

/**
 * The way a car parked in this stall faces, as a plan heading. Chargers: the stall's bearing. Bays: north. Staging:
 * nose-in, away from the aisle the car backs out into, as TwinMotionDriver.parkedHeading parks it (that function lives
 * in the motion driver, which a camera module does not load; this is the same rule over the same corridors).
 */
export function stallHeading(type: string, p: { x: number; y: number; angle: number }): number {
  if (type === 'dcfc' || type === 'l2') return headingOfBearing(p.angle);
  if (type === 'wash' || type === 'service') return headingOfBearing(0);
  if (p.angle === 90 || p.angle === 270) {
    const aisle = [WEST_AISLE_X, TEMP_LANE_X, EAST_AISLE_X].reduce((b, x) => (Math.abs(x - p.x) < Math.abs(b - p.x) ? x : b));
    return p.x < aisle ? Math.PI : 0;
  }
  const lane = [N1_LANE_Y, SOUTH_LANE_Y].reduce((b, y) => (Math.abs(y - p.y) < Math.abs(b - p.y) ? y : b));
  return p.y < lane ? -Math.PI / 2 : Math.PI / 2;
}

/** The fixed framing a shot opens on (what a station preset applies, and what the tests hold). */
export function openingPose(s: Shot): { position: V3; target: V3 } {
  return shotPose(s, 0);
}

/** Rounded to a centimetre, for presets written as numbers. */
export function rounded(v: V3): V3 {
  return v.map((n) => Math.round(n * 100) / 100) as V3;
}

// ── the overview shots ──────────────────────────────────────────────────────

/**
 * The 3 shots of the whole depot (Chase: "1-3 overhead/hero shots"). Bird Eye looks down from the south, north up and
 * east right, as the 2D plan reads; Aerial is the high three-quarter view from the south-west (it was 'Operator');
 * Hero is the low view across the depot from the south-east. Tuned and live-verified 2026-07-22.
 */
export const OVERVIEW_FRAMINGS = {
  'Bird Eye': { position: [0, 210, -60] as V3, target: [0, 0, -4] as V3 },
  'Aerial': { position: [170, 90, -120] as V3, target: [0, 0, 20] as V3 },
  'Hero': { position: [-95, 14, -75] as V3, target: [-47, 6, 25] as V3 },
};
export type OverviewName = keyof typeof OVERVIEW_FRAMINGS;
export const OVERVIEW_NAMES = Object.keys(OVERVIEW_FRAMINGS) as OverviewName[];

/** An overview as a tour shot: a slow turn about its target and a little closer. */
export function overviewShot(name: OverviewName): Shot {
  const f = OVERVIEW_FRAMINGS[name];
  const o = orbitOf(f.position, f.target);
  return {
    kind: 'overview', label: 'OTTOYARD depot', focus: [...f.target] as V3,
    from: { ...o, yaw: o.yaw - 5 }, to: { ...o, yaw: o.yaw + 5, dist: o.dist * 0.94 },
  };
}
