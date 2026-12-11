import { ARRIVAL_ARCH, CANOPIES, EXIT_ARCH, REAR_LANE_Y } from '@/lib/sitePlan';
import { STATION_KINDS, stallHeading, type RobotState, type StationKind, type Subject } from './stationShots';
import { atWorkRank } from './robotAtWork';

/**
 * WHICH STATIONS ARE WORKING RIGHT NOW: the tour's eyes (CameraTour.tsx, via liveStations.ts) and the station presets' (DepotScene3D).
 *
 * It reads the roster (each car's status and stall), the stalls and the cars' live poses and speeds, and says, for
 * every station kind, the subjects mid-operation there: a car on a fast charger with its arm on it, a car under a wash
 * machine at work, a car driving in through the arrival arch. Where the motion driver plays a station's machine, the
 * station is working only while that machine is off home (robotAtWork.ts), and one that moves comes first. A VIEW choice
 * only: it decides where a camera looks, nothing else.
 *
 * Parked means within PARKED_U of the stall's pose: the motion driver lays a docked car on its stall pose exactly, and
 * a car still 1.5u off has no service window yet (TwinMotionDriver, the parked band).
 */

export const PARKED_U = 1.5;
/** A car moving slower than this (plan u a second of wall clock) is not driving anywhere worth a shot. */
export const MOVING_U_S = 0.8;
/** How near its staging stall a moving car is pulling in or backing out (plan u). */
export const STAGING_NEAR_U = 18;

export interface ActivityCar {
  id: string;
  status: string;
  assignedStall: string | null;
  label?: string;
}
export interface ActivityStall {
  id: string;
  type: string;
  position: { x: number; y: number; angle: number };
}
export interface LivePose { x: number; y: number; heading: number }

/** The stations with a machine the motion driver plays: the charge arm, the clean arm, the wash machine, the tire machine. */
export type RobotStation = 'chargeArm' | 'cleanArm' | 'wash' | 'service';

export interface ActivityInput {
  vehicles: readonly ActivityCar[];
  stalls: readonly ActivityStall[];
  pose: (id: string) => LivePose | undefined;
  /** plan units a second of wall clock; 0 for a car never sampled */
  speed: (id: string) => number;
  /**
   * What the machine at this stall or bay is doing (robotAtWork.ts), or undefined when no session covers it. With an
   * answer, a station is working only while its machine is off home; without one, the car's status says, as before.
   */
  robot?: (station: RobotStation, unitId: string) => RobotState | undefined;
  /** A charger car's inlet, plan units along it from its centre, or undefined when not known. */
  portAlong?: (carId: string) => number | undefined;
}

type Rect = { x0: number; x1: number; y0: number; y1: number };
const inRect = (p: { x: number; y: number }, r: Rect) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;

/** The inbound lane from the gate through the arrival arch to the south collector. */
const ARRIVAL_ZONE: Rect = { x0: ARRIVAL_ARCH.cx - 10, x1: ARRIVAL_ARCH.cx + 10, y0: ARRIVAL_ARCH.cy - 14, y1: ARRIVAL_ARCH.cy + 26 };
/** The outbound lane from the south collector through the exit arch to the west gate. */
const EXIT_ZONE: Rect = { x0: EXIT_ARCH.cx - 10, x1: EXIT_ARCH.cx + 10, y0: EXIT_ARCH.cy - 18, y1: EXIT_ARCH.cy + 20 };
/** The rear apron behind the bays, where cars pull out of them. */
const BAY_EXIT_ZONE: Rect = { x0: 100, x1: 225, y0: 4, y1: REAR_LANE_Y + 12 };
/** Canopy A, the hall the fast charger hall shot looks up. */
const HALL_A: Rect = (() => { const a = CANOPIES[0]; return { x0: a.x - 10, x1: a.x + a.w + 10, y0: a.y, y1: a.y + a.h }; })();
/** Where a chase camera would run through roofs, walls and machines: the canopies and the bays. */
const NO_CHASE: Rect[] = [
  { x0: CANOPIES[0].x - 3, x1: CANOPIES[CANOPIES.length - 1].x + CANOPIES[CANOPIES.length - 1].w + 3, y0: CANOPIES[0].y - 3, y1: CANOPIES[0].y + CANOPIES[0].h + 3 },
  { x0: 64, x1: 216, y0: 24, y1: 58 },
];

/** Is the car at plan heading θ heading north (y falling) / south? Within 60° of it. */
const headingNorth = (h: number) => -Math.sin(h) > 0.5;
const headingSouth = (h: number) => Math.sin(h) > 0.5;

/**
 * Every station kind's subjects mid-operation, in a stable order (by car id), so a camera that steps through them
 * steps through the same list from one call to the next. A kind with none is idle.
 */
export function activeSubjects(input: ActivityInput): Record<StationKind, Subject[]> {
  const out = Object.fromEntries(STATION_KINDS.map((k) => [k, [] as Subject[]])) as Record<StationKind, Subject[]>;
  const stalls = new Map(input.stalls.map((s) => [s.id, s]));
  const cars = [...input.vehicles].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  let hallBusy = false;

  for (const v of cars) {
    const p = input.pose(v.id);
    if (!p) continue;
    const moving = input.speed(v.id) >= MOVING_U_S;
    const st = v.assignedStall ? stalls.get(v.assignedStall) : undefined;
    const atStall = st ? Math.hypot(p.x - st.position.x, p.y - st.position.y) <= PARKED_U : false;

    if (st && atStall) {
      // Served in place. A charger or bay subject is its STALL's pose (the recipes are in the stall's frame), named
      // by the stall.
      const sub: Subject = { x: st.position.x, y: st.position.y, heading: stallHeading(st.type, st.position), stallId: st.id, carId: v.id };
      const robot = (k: RobotStation) => input.robot?.(k, st.id);
      // a machine with a session works while it is off home; one with none, while its car's status says so
      const working = (r: RobotState | undefined, byStatus: boolean) => (r ? r !== 'idle' : byStatus);
      const charging = v.status === 'charging';
      if (st.type === 'dcfc') {
        const arm = robot('chargeArm'), clean = robot('cleanArm');
        // the arm works from the first move to the port to its last move home, and is on the car all through the charge
        if (working(arm, charging)) out.chargeArm.push({ ...sub, robot: arm, portAlong: input.portAlong?.(v.id) });
        if (working(clean, charging)) out.cleanArm.push({ ...sub, robot: clean });
        if (charging && inRect(st.position, HALL_A)) hallBusy = true;
      } else if (st.type === 'l2' && charging) out.l2.push(sub);
      else if (st.type === 'wash') { const r = robot('wash'); if (working(r, true)) out.wash.push({ ...sub, robot: r }); }
      // a service bay's tire machine plays only for a tire job: a seat for a technician's work leaves it at home
      else if (st.type === 'service') { const r = robot('service'); if (working(r, true)) out.service.push({ ...sub, robot: r }); }
      continue;
    }
    if (!moving) continue;

    // On the move: the gates' arches, the bays' rear apron, a staging stall, or just driving.
    if (inRect(p, ARRIVAL_ZONE) && headingNorth(p.heading)) out.arrival.push({ ...p, carId: v.id });
    if (inRect(p, EXIT_ZONE) && headingSouth(p.heading)) out.exit.push({ ...p, carId: v.id });
    if (inRect(p, BAY_EXIT_ZONE)) out.bayExit.push({ ...p, carId: v.id });
    if (inRect(p, HALL_A)) hallBusy = true;
    if (st && st.type === 'staging' && Math.hypot(p.x - st.position.x, p.y - st.position.y) <= STAGING_NEAR_U) {
      out.staging.push({ x: st.position.x, y: st.position.y, heading: stallHeading(st.type, st.position), stallId: st.id, carId: v.id });
    }
    if (!NO_CHASE.some((r) => inRect(p, r))) out.car.push({ ...p, carId: v.id, label: v.label });
  }
  // the hall shot is one fixed place: one subject says it is busy
  if (hallBusy) out.dcfcHall.push({ x: HALL_A.x0, y: HALL_A.y0, heading: 0 });
  // a machine that moves now first, then one that holds on its car (a stable sort: by car id within each)
  for (const k of ['chargeArm', 'cleanArm', 'wash', 'service'] as const) {
    out[k].sort((a, b) => atWorkRank(a.robot) - atWorkRank(b.robot));
  }
  return out;
}

/**
 * Plan speeds from live poses, sampled at a steady interval of wall clock (the poses move every frame; a speed over a
 * quarter second is steady enough to say who is driving). One per camera, never shared with the world.
 */
export class SpeedSampler {
  private last = new Map<string, { x: number; y: number; t: number }>();
  private speeds = new Map<string, number>();
  private at = -Infinity;

  constructor(private readonly everyMs = 250) {}

  /** Sample every car in `cars` if `everyMs` has passed since the last sample. */
  sample(nowMs: number, cars: readonly { id: string }[], pose: (id: string) => LivePose | undefined): void {
    if (nowMs - this.at < this.everyMs) return;
    this.at = nowMs;
    const seen = new Set<string>();
    for (const { id } of cars) {
      const p = pose(id);
      if (!p) continue;
      seen.add(id);
      const prev = this.last.get(id);
      if (prev && nowMs > prev.t) this.speeds.set(id, Math.hypot(p.x - prev.x, p.y - prev.y) / ((nowMs - prev.t) / 1000));
      this.last.set(id, { x: p.x, y: p.y, t: nowMs });
    }
    for (const id of [...this.last.keys()]) if (!seen.has(id)) { this.last.delete(id); this.speeds.delete(id); }
  }

  speed = (id: string): number => this.speeds.get(id) ?? 0;
}
