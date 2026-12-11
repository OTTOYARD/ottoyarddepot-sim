/**
 * THE TIRE SESSION — what a service bay's OTTO-TIRE machine is doing this frame, reduced from what the twin says is
 * true. The wash machine's shape (ottoWash/washSession.ts) for the same reasons: pure in (previous session, inputs), no
 * module state, and the machine finishes on the car it started on.
 *
 * THE TWIN OWNS THE SEAT, THE RENDERER OWNS THE CHOREOGRAPHY. OTTO-Q seats a car in a service bay for its tire work
 * (otto-q-core 0842: a worn set replaced, or the quarterly rotation) and times the seat, and the snapshot says when the
 * seat started, when it ends and what work it is for (0762 `bay_seat`, 0843 `work`). This reducer plays the machine's
 * program for the car's own model (tireCellProgram.ts, OTTO-TIRE v2) inside that window:
 *   · it STARTS when the car stands on the bay's pose, its seat is on, and the seat's work is a tire job; a seat for any
 *     other work (a fault repair, preventive maintenance) leaves the machine at home;
 *   · its PACE is fixed as it starts: the program is played to end WORK_END_MARGIN_S before the seat does, no slower than
 *     RATE_FILL_MIN and no faster than RATE_MAX times its nominal speed, so the machine works through the whole seat. A
 *     seat that renews the brakes (otto-q-core 0870) is the exception: a technician fits them with the arms parked
 *     (Chase, 2026-12-06), so there the machine plays no slower than RATE_MIN and parks when it is done. A page that opens
 *     part way through a seat joins the program where it would be;
 *   · when the seat ends first, or the car is not the one it started on, it FINISHES from wherever it is: every axis goes
 *     home in FINISH_S along a straight line of each head in the bay, and the lift lowers the car as it does;
 *   · but never with a wheel off a hub or its nuts loose. If the seat ends inside such a span of the program (from the
 *     first nut loosened to the last nut torqued), the machine first SECURES the car: it plays the program on, or back,
 *     to the nearer end of the span, at RATE_MAX, and only then goes home.
 *
 * The car on the lift: carRise() is how far the lift has raised the car's body above the floor's rest, read from the
 * rams against the car's own sills (a pad touches its sill when the ram's rise equals the sill's height).
 */
import { CYCLE_MODEL, TIRE_VEHICLES, type TireJob, type TireVehicle } from './tireProgram';
import { cellAngles, cellCycle, cellHome, lerpCell, type CellCycle, type CellPlan, type CellState } from './tireCellProgram';
import { wheelDrop, wheelPlaces, type WheelPlace } from './tireWheels';

/** The machine's state: OTTO-TIRE v2's (2 arms on tracks, the lift), since the yard draws v2 (2026-12-04). */
type BayState = CellState;
type TireCycle = CellCycle;
const homeState = cellHome;
const lerpState = lerpCell;
const tireAngles = cellAngles;
const tireCycle = cellCycle;

/** The program ends this long before the twin's seat does, sim seconds: the car drives off a lowered lift. */
export const WORK_END_MARGIN_S = 20;
/** The program's pace limits, program seconds per sim second. RATE_FILL_MIN: the slowest pace, so one program fills a
 *  seat that carries a technician's work too (about 40 min, the machine's own job 6 to 10). Chase, 2026-12-11: "The
 *  vehicle getting tires service sat in the bay for a long time with little to no movement or robotic action": at 0.5 the
 *  machine finished in the seat's first half and stood at home for the rest. At the depot's 3x clock 0.2 is 0.6x real
 *  speed. RATE_MIN: the slowest pace on a seat whose brakes a technician renews with the arms parked. */
export const RATE_FILL_MIN = 0.2;
export const RATE_MIN = 0.5;
export const RATE_MAX = 2.5;
/** How long the machine takes to go home from wherever it was when the seat ended early, sim seconds. */
export const FINISH_S = 12;

export type TirePhase = 'home' | 'working' | 'finishing';

export interface TireSession {
  phase: TirePhase;
  /** the car this program is for; held to the end, so the machine finishes on the car it started on */
  vehicleId: string | null;
  job: TireJob | null;
  /** the fleet model whose program plays (null: none named, the Model Y's) */
  model: string | null;
  /** program seconds into the cycle */
  t: number;
  /** program seconds per sim second, fixed when the program starts */
  rate: number;
  /** finishing: the machine's state when it began to go home, and sim seconds since */
  from: BayState | null;
  finishT: number;
  /** finishing, first part: the program second the machine plays to (on or back) so that every hub carries a torqued
   *  wheel before it goes home. Absent or null once the car is secure. */
  secureTo?: number | null;
  /** the car the last finished program was for */
  completedFor: string | null;
  /** the wall cells the program uses (wheelWall.planFor), fixed when it starts; absent or null: the default plan.
   *  Kept, with `completedJob`, after a program that ran to its end, until the car has gone. */
  plan?: CellPlan | null;
  /** the job the last program did when it ran to its end; absent or null when the seat ended first */
  completedJob?: TireJob | null;
}

export const IDLE_TIRE: TireSession = Object.freeze({
  phase: 'home', vehicleId: null, job: null, model: null, t: 0, rate: 1, from: null, finishT: 0, completedFor: null,
}) as TireSession;

export interface TireInput {
  /** sim seconds since the last call */
  dt: number;
  /** the car in this bay, or null */
  vehicleId: string | null;
  /** the twin has this car's seat on in this bay, and the car stands on the bay's pose */
  active: boolean;
  /** the seat's tire job (tireProgram.tireJobFor of the seat's work), or null when it is for other work */
  job: TireJob | null;
  /** the car's fleet model key, or null */
  model: string | null;
  /** sim seconds until the seat ends, or null when the twin published no end */
  endsInS: number | null;
  /** sim seconds since the twin seated the car, or null when it published no start */
  sinceS: number | null;
  /** the wall cells the car's job uses, from what OTTO-Q says the bay's walls hold (wheelWall.planFor); absent or null:
   *  the default plan */
  plan?: CellPlan | null;
  /** the seat renews the brakes (otto-q-core 0870): a technician fits them with the arms parked, so the machine does its
   *  job first (no slower than RATE_MIN) and parks */
  brakes?: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The fleet vehicle the bay serves for a model key (the Model Y's when the model is unknown). */
export function tireVehicleForModel(model: string | null): TireVehicle {
  return TIRE_VEHICLES.find((v) => v.key === model) ?? TIRE_VEHICLES.find((v) => v.key === CYCLE_MODEL)!;
}

const cycles = new Map<string, TireCycle>();
/** One model's program for one job, built once. */
export function tireCycleFor(model: string | null, job: TireJob, plan: CellPlan | null = null): TireCycle {
  const v = tireVehicleForModel(model);
  // a rotation takes nothing from the stock: one program whatever the plan
  const p = job === 'replacement' ? plan : null;
  const key = p ? `${v.key}:${job}:${p.newCol.join(',')}:${p.oldCol.join(',')}` : `${v.key}:${job}`;
  let c = cycles.get(key);
  if (!c) { c = p ? tireCycle(v, job, p) : tireCycle(v, job); cycles.set(key, c); }
  return c;
}

/** The step index and fraction at `t` program seconds (clamped to the cycle). */
function locate(c: TireCycle, t: number): { i: number; u: number } {
  let acc = 0;
  for (let i = 0; i < c.steps.length; i++) {
    const s = c.steps[i].seconds;
    if (t < acc + s || i === c.steps.length - 1) return { i, u: s > 0 ? clamp((t - acc) / s, 0, 1) : 1 };
    acc += s;
  }
  return { i: 0, u: 0 };
}

/**
 * The spans of a program, in program seconds, in which the car is NOT secure: a hub is bare, a head holds a wheel, or a
 * wheel's nuts are loose (from the start of an `unbolt` step to the end of the next `torque` step). Merged and in order.
 */
const spans = new WeakMap<TireCycle, [number, number][]>();
export function unsecureSpans(c: TireCycle): [number, number][] {
  let out = spans.get(c);
  if (out) return out;
  const raw: [number, number][] = [];
  let acc = 0, loose: number | null = null;
  for (const st of c.steps) {
    const end = acc + st.seconds;
    if (st.wheels.head !== null || st.wheels.hub[0] === null || st.wheels.hub[1] === null) raw.push([acc, end]);
    if (loose === null && /unbolt$/.test(st.id)) loose = acc;
    if (loose !== null && /torque$/.test(st.id)) { raw.push([loose, end]); loose = null; }
    acc = end;
  }
  if (loose !== null) raw.push([loose, acc]);
  raw.sort((a, b) => a[0] - b[0]);
  out = [];
  for (const r of raw) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], r[1]); else out.push([r[0], r[1]]);
  }
  spans.set(c, out);
  return out;
}
/** Where the program must be played to before the machine may go home from `t`: the nearer end of the span `t` is in
 *  (on, when they are equally near), or null when the car is secure at `t`. */
export function secureTarget(c: TireCycle, t: number): number | null {
  const sp = unsecureSpans(c).find(([a, b]) => t > a + 1e-9 && t < b - 1e-9);
  if (!sp) return null;
  return t - sp[0] < sp[1] - t ? sp[0] : sp[1];
}
/** The session is securing the car: the first part of finishing, in which the program still plays. */
export const tireSecuring = (s: TireSession): boolean => s.phase === 'finishing' && s.secureTo != null && !!s.job;
/** The program is in play: at work, or securing the car. */
const playing = (s: TireSession): boolean => (s.phase === 'working' && !!s.job) || tireSecuring(s);

/** The machine's state for a session. */
export function tireStateOf(s: TireSession): BayState {
  if (playing(s) && s.job) {
    const c = tireCycleFor(s.model, s.job, s.plan);
    const { i, u } = locate(c, s.t);
    return c.stateAt(i, u);
  }
  if (s.phase === 'finishing' && s.from) return lerpState(s.from, homeState(), clamp(s.finishT / FINISH_S, 0, 1));
  return homeState();
}

/** The machine's joints for a session (tireCellProgram.cellAngles), what TireBay.tsx draws. */
export function tireSessionAngles(s: TireSession): Record<string, number> {
  return tireAngles(tireStateOf(s));
}

/** The step the program is on, or null at home or finishing: for the car's Q card and the trace. */
export function tireStepOf(s: TireSession): { id: string; label: string } | null {
  if (tireSecuring(s)) return { id: 'secure', label: 'The arms make the wheels safe before they go back' };
  if (s.phase !== 'working' || !s.job) return null;
  const c = tireCycleFor(s.model, s.job, s.plan);
  const st = c.steps[locate(c, s.t).i];
  return { id: st.id, label: st.label };
}

/** How far the lift has raised the car's body above its rest on the floor, metres (0 when it is not on the pads). */
export function carRise(s: TireSession): number {
  if (s.phase === 'home') return 0;
  const v = tireVehicleForModel(s.model);
  const q = tireStateOf(s);
  return Math.max(0, (Math.max(0, q.liftF - v.sillFront) + Math.max(0, q.liftR - v.sillRear)) / 2);
}

/**
 * Every wheel of the job the session plays, in the bay's frame (tireWheels.ts), or null when no program is playing: at
 * home, and on the way home (after the car is secured when the seat ended early), the car stands on all 4 of its wheels
 * and none is loose.
 */
export function tireWheelsOf(s: TireSession): { vehicle: TireVehicle; job: TireJob; places: WheelPlace[] } | null {
  if (!playing(s) || !s.job) return null;
  const c = tireCycleFor(s.model, s.job, s.plan);
  const { i, u } = locate(c, s.t);
  return { vehicle: c.vehicle, job: s.job, places: wheelPlaces(c.vehicle, c.steps[i].wheels, c.stateAt(i, u), carRise(s)) };
}

/** What the car on the lift shows of its own wheels: how far they hang below the lifted body (metres), and whether each
 *  axle's hubs are bare (front, rear). The hubs carry a wheel again as soon as one is on them, the car's or a new one. */
export function carWheelsOf(s: TireSession): { drop: number; bare: readonly [boolean, boolean] } {
  const drop = wheelDrop(carRise(s));
  if (!playing(s) || !s.job) return { drop, bare: [false, false] };
  const c = tireCycleFor(s.model, s.job, s.plan);
  const book = c.steps[locate(c, s.t).i].wheels;
  return { drop, bare: [book.hub[0] === null, book.hub[1] === null] };
}

/** The car may move only while the machine is at home. */
export const tireLetsCarMove = (s: TireSession): boolean => s.phase === 'home';

/**
 * Advance one session by one step. At most one phase change a call, so no phase is skipped however the inputs move.
 */
export function advanceTireSession(prev: TireSession, input: TireInput): TireSession {
  const dt = Math.max(0, input.dt);
  const sameCar = input.vehicleId !== null && input.vehicleId === prev.vehicleId;

  if (prev.phase === 'home') {
    // the machine has finished on this car: it waits, at home, for the car to leave
    if (input.vehicleId !== null && input.vehicleId === prev.completedFor) return prev;
    // start only for a tire job's seat that is on; once the finished car has gone, forget it
    if (!input.active || !input.job || input.vehicleId === null) {
      return prev.completedFor !== null && input.vehicleId !== prev.completedFor ? IDLE_TIRE : prev;
    }
    const c = tireCycleFor(input.model, input.job, input.plan);
    const since = Math.max(0, input.sinceS ?? 0);
    const left = input.endsInS != null ? input.endsInS - WORK_END_MARGIN_S : null;
    // the pace that ends the program WORK_END_MARGIN_S before the seat does, from the seat's own start
    const floor = input.brakes ? RATE_MIN : RATE_FILL_MIN;
    const rate = left != null ? clamp(c.total / Math.max(1, since + left), floor, RATE_MAX) : 1;
    const t = Math.min(c.total, since * rate);
    return {
      phase: 'working', vehicleId: input.vehicleId, job: input.job, model: input.model, t, rate,
      from: null, finishT: 0, completedFor: null, plan: input.plan ?? null,
    };
  }

  if (prev.phase === 'working') {
    const c = tireCycleFor(prev.model, prev.job ?? 'replacement', prev.plan);
    if (!input.active || !sameCar) {
      // never leave with a wheel off a hub or its nuts loose: secure the car first, then go home
      const to = secureTarget(c, prev.t);
      if (to != null) return { ...prev, phase: 'finishing', from: null, finishT: 0, secureTo: to };
      return { ...prev, phase: 'finishing', from: tireStateOf(prev), finishT: 0, secureTo: null };
    }
    const t = prev.t + dt * prev.rate;
    if (t >= c.total) return { ...IDLE_TIRE, completedFor: prev.vehicleId, completedJob: prev.job, plan: prev.plan ?? null };
    return { ...prev, t };
  }

  // finishing, first part: the program plays on or back to where every hub carries a torqued wheel
  if (prev.secureTo != null && prev.job) {
    const step = dt * RATE_MAX;
    const gap = prev.secureTo - prev.t;
    if (Math.abs(gap) > step) return { ...prev, t: prev.t + Math.sign(gap) * step };
    const at = { ...prev, t: prev.secureTo };
    return { ...at, from: tireStateOf(at), finishT: 0, secureTo: null };
  }
  // finishing: home along a straight line
  const finishT = prev.finishT + dt;
  if (finishT >= FINISH_S) {
    // the job's wheels are all fitted when the hubs carry what the program's last step leaves on them
    const c = prev.job ? tireCycleFor(prev.model, prev.job, prev.plan) : null;
    const hub = c ? c.steps[locate(c, prev.t).i].wheels.hub : null;
    const last = c ? c.steps[c.steps.length - 1].wheels.hub : null;
    const fitted = !!hub && !!last && hub[0] !== null && hub[0] === last[0] && hub[1] === last[1];
    return fitted
      ? { ...IDLE_TIRE, completedFor: prev.vehicleId, completedJob: prev.job, plan: prev.plan ?? null }
      : { ...IDLE_TIRE, completedFor: prev.vehicleId };
  }
  return { ...prev, finishT };
}
