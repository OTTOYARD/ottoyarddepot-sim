// ============================================================================
// recordedDay: one lab day, read from a file, one tick at a time.
//
// Chase, 2026-12-29: "could we integrate that many vehicles into the actual simulation so that we can visually see
// hundreds of vehicles theoretically integrated into OTTO-Q and able to recall and return". The lab plays the production
// engine privately with several hundred cars, and otto-q-core lab/research/p4_max_throughput/record_day.py reads
// public.ottoq_twin_snapshot, the read the cockpit itself makes, after every tick of that day. `pack` keeps what the yard
// draws. This file turns tick n of it back into the same TwinSnapshot, so the yard's own scene and motion driver draw a
// recorded day exactly as they draw a live one.
//
// RECORDED, NOT LIVE. Nothing here asks the twin anything, and nothing here decides anything: a car is where the engine
// put it, in the state the engine gave it. A field the recording does not carry is absent from the snapshot, never filled.
//
// The file: whole numbers for cars, stalls and states, seconds from the start for clocks. The first tick carries everything
// and each later one carries what changed. Car positions are unpacked once into flat arrays, so any minute of the day is
// one lookup away; the few legs, holds and seats of a moment are rebuilt by playing the changes forward.
// ============================================================================
import type { TwinPort } from "@/lib/ottoChargeArm/vehiclePort";
import type { TwinLayout, TwinLeg, TwinSnapshot, TwinVehicle, TwinVisitAtom } from "@/lib/ottoTwin";

export interface DayWaits {
  n: number; mean: number | null; p50: number | null; p95: number | null; max: number | null; within_30_pct: number | null;
}
/** The rules a day ran under, as the lab's engine read them. A file from before they were kept carries none. */
export interface DayRules {
  charge_target_pct?: number; charge_target_lowest_pct?: number;
  /** hours the planner looks ahead, 0 when it does not; and the most battery at which it may then call a car early */
  look_ahead_h?: number; ahead_max_pct?: number;
  /** the battery at which a car is called for a charge at once; 0 or absent in a day from before that rule, when a car worked on to about 10% */
  return_by_pct?: number;
  battery_cooled_while_charging?: boolean;
  /** the dirt on its sensors, 0 to 1, from which a car can come early for a clean before a rush; 0 when no car does */
  sensor_early?: number;
  /** 1 on a day without the planner: each car comes home near 10% battery, and nobody looks first if a charger will be free */
  whatif_no_planning?: number;
  /** the number of the lab's rules. From 11 on no car works with an open fault, and a car known to be dirty comes home */
  rules?: number;
}
/** The day's own score (score_day.py), as the lab wrote it. Null where the lab has no value. */
export interface DayScore {
  charge_wait: DayWaits; wash_wait: DayWaits; bay_wait: DayWaits;
  any_wait_within_30_pct: number | null; over_30: number | null;
  visits: number | null; visits_per_car: number | null; departures: number | null; washes: number | null; charges: number | null;
  gate_to_ready: DayWaits; rider_hours_met_pct: number | null; miles_per_car: number | null; kwh_per_car: number | null;
  towed_or_stranded: number | null; left_short: number | null; left_with_work_open: number | null;
  most_resting_elsewhere: number | null; most_inside: number | null;
  why: Record<string, { visits: number; battery_at_call: number | null }> | null;
  /** did the day meet the lab's pass mark, and where not; absent in a file from before the mark was kept */
  pass?: boolean | null; fails_on?: string[] | null; rules?: DayRules | null;
  most_resting_elsewhere_day?: number | null; most_resting_elsewhere_night?: number | null;
  /** the most cars that stood still in the city in one minute, by their own speed readings: the better count, where a file has it */
  most_parked_in_the_city_day?: number | null; most_parked_in_the_city_night?: number | null;
  /** the faults that came up on the road, and the minutes from each to the call home; absent before the lab's rules 11 */
  faults?: { came_up: number; called: DayWaits | null; not_called: number } | null;
  left_with_a_fault_open?: number | null;
  /** departures of a car with one or two small trouble codes. Before the lab's rules 11 such a car worked on, and the third code called it to a service bay */
  left_with_one_or_two_small_codes_open?: number | null;
  /** `rider_hours_met_pct` counts what riders ask for up to 90% of the fleet; this one counts everything that they ask for */
  met_of_all_riders_pct?: number | null;
  longest_out_h?: number | null;
}

type LegRow = [number] | [number, number, number, string, string | null, string, number, number, number | null, number | null, number | null, string];
type StallRow = [number] | [number, Record<string, unknown>];
type ArmRow = Record<string, unknown>;
type SeatRow = { since: number | null; ends_at: number | null; work?: string[] | null; why?: Record<string, string> | null; brakes?: boolean | null };
type WorkRow = [number, SeatRow | null, ArmRow[] | null];
/** One job of the day, as the lab's scorer counts it: when it began (seconds from the start), what it was (0 a charge, 1 a wash,
 *  2 work in a service bay), the minutes it had waited, and the car. */
export type JobRow = [number, 0 | 1 | 2, number, number];
/** seconds from the start, cars riders ask for, [car, state, stall, battery]…, seats and arm work, legs, stalls */
type TickRow = [number, number | null, number[], WorkRow[], LegRow[], StallRow[]];

export interface DayFile {
  v: 1; name: string; run: string; seed: number; fleet: number; from: string; step_s: number;
  arm: NonNullable<TwinSnapshot["arm"]>["timings"]; layout: TwinLayout;
  cars: [string, string, string, string | null, string, number][]; ports: TwinPort[]; states: string[];
  score: DayScore; ticks: TickRow[];
  /** Every job's start and wait; the jobs that still waited when the day ended, with their minutes so far; and the power of all
   *  chargers each minute, in kW, from their own meters. Absent in a file from before the lab kept them. */
  jobs?: JobRow[]; still_waiting?: [number, number][]; kw?: number[];
  /** how many cars riders would take each minute if the fleet had no end. A tick's own number is the engine's target, and that one stops at 90% of the fleet */
  riders?: number[];
}

/** The jobs that began up to a moment of the day. */
export interface SoFar { jobs: number; charges: number; chargeWait: number | null; longest: number | null; over30: number }
const RULE_MIN = 30;   // the owner's standard: a job starts within 30 minutes

/** What a car is doing, in the words of the board. Six groups, and every state of the engine falls in one. */
export type CarGroup = "out" | "home" | "waiting" | "charging" | "bay" | "ready";
export const CAR_GROUPS: readonly CarGroup[] = ["out", "home", "waiting", "charging", "bay", "ready"];
const GROUP_OF: Record<string, CarGroup> = {
  deployed: "out", offline: "out", en_route_to_deployment: "out",
  en_route_to_depot: "home",
  arrived_at_gate: "waiting", staged_awaiting_service: "waiting", emergency_staged: "waiting",
  charge_complete_holding: "waiting", service_complete_holding: "waiting",
  charging_dcfc: "charging", charging_l2: "charging",
  in_wash_bay: "bay", in_detail_bay: "bay", in_service_bay: "bay", tow_requested: "bay", out_of_service: "bay",
  staged_for_departure: "ready",
};
/** A state this app has no group for is work the car still waits for: never "ready" by default. */
export const groupOf = (state: string): CarGroup => GROUP_OF[state] ?? "waiting";
const UNKNOWN = 255;   // a battery the recording does not carry
const NOWHERE = -1;    // no stall

export class DayError extends Error {}

/** Reads a day's file, or says what is wrong with it. */
export function readDay(raw: unknown): RecordedDay {
  const f = raw as Partial<DayFile> | null;
  if (!f || typeof f !== "object" || f.v !== 1) throw new DayError("This file is not a recorded day.");
  if (!Array.isArray(f.cars) || !f.cars.length || !Array.isArray(f.states) || !Array.isArray(f.ticks) || !f.ticks.length || !f.layout?.stalls?.length || !f.score || !f.run) {
    throw new DayError("The recorded day is not complete.");
  }
  if (!Number.isFinite(Date.parse(String(f.from)))) throw new DayError("The recorded day has no start time.");
  return new RecordedDay(f as DayFile);
}

export class RecordedDay {
  readonly ticks: number;
  readonly fleet: number;
  readonly startMs: number;
  /** Seconds from the start, a tick. */
  readonly at: Float64Array;
  /** Cars in each group, a tick: counts[tick * 6 + group]. */
  readonly counts: Uint16Array;
  /** The engine's target for cars out, a tick, which counts riders up to 90% of the fleet; -1 where the recording does not say. */
  readonly asked: Int16Array;
  /** The mean battery of the cars that the recording has one for, in percent, a tick; NaN with none. */
  readonly battery: Float32Array;
  /** Every job of the day in the order they began; none where the file has none. */
  readonly jobs: readonly JobRow[];
  private readonly run: SoFar[];                       // run[n] = the first n jobs together
  private readonly state: Uint8Array;
  private readonly stall: Int16Array;
  private readonly soc: Uint8Array;
  private readonly group: Uint8Array;                  // group number of each state
  private readonly ports: (TwinPort | null)[];
  // the moment the cursor stands on, for what is kept only as changes
  private cursor = -1;
  private legs = new Map<number, LegRow>();
  private stalls = new Map<number, Record<string, unknown>>();
  private work = new Map<number, WorkRow>();

  constructor(readonly file: DayFile) {
    const n = (this.fleet = file.cars.length), T = (this.ticks = file.ticks.length);
    this.startMs = Date.parse(file.from);
    this.at = new Float64Array(T);
    this.asked = new Int16Array(T).fill(-1);
    this.counts = new Uint16Array(T * CAR_GROUPS.length);
    this.state = new Uint8Array(T * n);
    this.stall = new Int16Array(T * n).fill(NOWHERE);
    this.soc = new Uint8Array(T * n).fill(UNKNOWN);
    this.group = Uint8Array.from(file.states, (s) => CAR_GROUPS.indexOf(groupOf(s)));
    this.ports = file.cars.map((c) => (c[5] >= 0 ? file.ports[c[5]] ?? null : null));
    this.battery = new Float32Array(T);
    this.jobs = [...(file.jobs ?? [])].sort((a, b) => a[0] - b[0]);
    this.run = [{ jobs: 0, charges: 0, chargeWait: null, longest: null, over30: 0 }];
    let waited = 0;
    for (const [, kind, min] of this.jobs) {
      const p = this.run[this.run.length - 1], charges = p.charges + (kind === 0 ? 1 : 0);
      if (kind === 0) waited += min;
      this.run.push({ jobs: p.jobs + 1, charges, chargeWait: charges ? waited / charges : null, longest: Math.max(p.longest ?? 0, min), over30: p.over30 + (min > RULE_MIN ? 1 : 0) });
    }
    for (let k = 0; k < T; k++) {
      const [sec, asked, cars] = file.ticks[k];
      const o = k * n;
      this.at[k] = sec;
      if (typeof asked === "number") this.asked[k] = asked;
      if (k) {
        this.state.copyWithin(o, o - n, o);
        this.stall.copyWithin(o, o - n, o);
        this.soc.copyWithin(o, o - n, o);
      }
      for (let i = 0; i < cars.length; i += 4) {
        const c = o + cars[i];
        this.state[c] = cars[i + 1];
        this.stall[c] = cars[i + 2];
        this.soc[c] = cars[i + 3] < 0 ? UNKNOWN : Math.max(0, Math.min(100, cars[i + 3]));
      }
      let sum = 0, read = 0;
      for (let i = 0; i < n; i++) {
        this.counts[k * CAR_GROUPS.length + this.group[this.state[o + i]]]++;
        if (this.soc[o + i] !== UNKNOWN) { sum += this.soc[o + i]; read++; }
      }
      this.battery[k] = read ? sum / read : NaN;
    }
  }

  clockMs(k: number): number { return this.startMs + this.at[k] * 1000; }
  count(k: number, g: CarGroup): number { return this.counts[k * CAR_GROUPS.length + CAR_GROUPS.indexOf(g)]; }
  onSite(k: number): number { return this.count(k, "waiting") + this.count(k, "charging") + this.count(k, "bay") + this.count(k, "ready"); }
  groupAt(k: number, car: number): CarGroup { return CAR_GROUPS[this.group[this.state[k * this.fleet + car]]]; }
  /** Whole percent, or null where the recording has none. */
  batteryAt(k: number, car: number): number | null { const s = this.soc[k * this.fleet + car]; return s === UNKNOWN ? null : s; }
  carId(car: number): string { return this.file.cars[car][0]; }
  /** How many jobs had begun by this many seconds from the start. */
  jobsBy(sec: number): number {
    let lo = 0, hi = this.jobs.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.jobs[m][0] <= sec) lo = m + 1; else hi = m; }
    return lo;
  }
  /** What those jobs come to. */
  soFar(sec: number): SoFar { return this.run[this.jobsBy(sec)]; }
  /** The power of all chargers at this tick in kW, or null where the file has none. */
  kwAt(k: number): number | null { return this.file.kw?.[Math.round(this.at[k] / (this.file.step_s || 60))] ?? null; }
  /** The cars that riders ask for at this tick: all of them, where the file has that, else the engine's target. Null where the recording has neither. */
  riders(k: number): number | null {
    const all = this.file.riders?.[Math.round(this.at[k] / (this.file.step_s || 60))];
    return typeof all === "number" ? all : this.asked[k] < 0 ? null : this.asked[k];
  }
  /** The most cars that riders ask for at one time, and never less than the fleet: the height of a chart that shows both. */
  get mostCars(): number { let n = this.fleet; for (let k = 0; k < this.ticks; k++) n = Math.max(n, this.riders(k) ?? 0); return n; }
  /** The last tick at or before this many seconds from the start. */
  tickAt(sec: number): number {
    let lo = 0, hi = this.ticks - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.at[m] <= sec) lo = m; else hi = m - 1; }
    return lo;
  }

  private seek(k: number): void {
    if (k < this.cursor) { this.cursor = -1; this.legs.clear(); this.stalls.clear(); this.work.clear(); }
    for (let j = this.cursor + 1; j <= k; j++) {
      const [, , cars, work, legs, stalls] = this.file.ticks[j];
      // a car that changed carries its seat and its arm's work again, so what it had is gone unless it is said again
      for (let i = 0; i < cars.length; i += 4) this.work.delete(cars[i]);
      for (const w of work) this.work.set(w[0], w);
      for (const l of legs) if (l.length === 1) this.legs.delete(l[0]); else this.legs.set(l[0], l);
      for (const s of stalls) if (s.length === 1) this.stalls.delete(s[0]); else this.stalls.set(s[0], s[1]);
    }
    this.cursor = k;
  }

  private iso(sec: unknown): string | null { return typeof sec === "number" ? new Date(this.startMs + sec * 1000).toISOString() : null; }
  private stallId(i: unknown): string | null { return typeof i === "number" && i >= 0 ? this.file.layout.stalls[i]?.id ?? null : null; }

  /**
   * Tick k as the cockpit reads it. `view` names the showing: a new name makes the yard place every car where it stands
   * (after a jump in time), the same name lets it drive the cars from the tick before. `sec` is the clock between ticks.
   */
  snapshot(k: number, view: string, speed: number, sec: number = this.at[k]): TwinSnapshot {
    this.seek(k);
    const f = this.file, n = this.fleet, o = k * n;
    const counts: Record<string, number> = {};
    const vehicles: TwinVehicle[] = f.cars.map((c, i) => {
      const state = f.states[this.state[o + i]];
      counts[state] = (counts[state] ?? 0) + 1;
      const [, seat, arm] = this.work.get(i) ?? [i, null, null];
      const v: TwinVehicle = {
        id: c[0], av_id: c[1], make: c[2], model: c[3], platform: c[4], port: this.ports[i],
        state, soc: this.soc[o + i] === UNKNOWN ? NaN : this.soc[o + i], stall_id: this.stallId(this.stall[o + i]),
        bay_seat: seat ? { ...seat, since: this.iso(seat.since), ends_at: this.iso(seat.ends_at) } : null,
      };
      // Only the arm's own jobs were recorded. A car without one carries no visit at all: "not published", not "no visit".
      if (arm) v.visit = { visit_id: `${f.run}:${i}`, visit_status: "in_progress", archetype: null, urgency: null, arrived_at: null, target_soc: null, soc_at_arrival: null, est_charge_min: null, atoms: arm.map((a) => this.atom(a)) };
      return v;
    });
    const legs: TwinLeg[] = [];
    for (const [id, l] of this.legs) {
      if (l.length === 1) continue;
      const [, car, seq, leg_type, intent, kind, from, to, start, end, duration_s, geometry] = l;
      legs.push({ leg_id: `${f.run}:${id}`, vehicle_id: f.cars[car][0], seq, leg_type, intent, kind, from_stall: this.stallId(from), to_stall: this.stallId(to),
        from_x: null, from_y: null, to_x: null, to_y: null, start_sim: this.iso(start), end_sim: this.iso(end), duration_s, status: "active", geometry });
    }
    const stalls_status: TwinSnapshot["stalls_status"] = [];
    for (const [i, s] of this.stalls) {
      const id = this.stallId(i);
      if (!id) continue;
      const car = (x: unknown) => (typeof x === "number" ? f.cars[x]?.[0] ?? null : null);
      stalls_status.push({ ...(s as object), id, status: String(s.status ?? ""), vehicle_id: car(s.vehicle_id), reserved_by: car(s.reserved_by),
        tether_until: this.iso(s.tether_until), fault_until: this.iso(s.fault_until) });
    }
    return {
      run: { sim_run_id: `${f.run}#${view}`, scenario: f.name, status: "running", sim_clock: new Date(this.startMs + sec * 1000).toISOString(), tick_count: k, time_scale: 1, seed: f.seed, playback_mode: "live", speed_x: speed },
      fleet: { counts, total: n, vehicles }, legs, stalls_status, arm: { timings: f.arm ?? null },
    } as TwinSnapshot;
  }

  private atom(a: ArmRow): TwinVisitAtom {
    return { must_do: false, est_min: null, svc: String(a.svc), status: String(a.status), performed_by: (a.performed_by as string) ?? null, started_at: this.iso(a.started_at), ends_at: this.iso(a.ends_at), done_at: this.iso(a.done_at),
      robot_stall_id: this.stallId(a.robot_stall_id), cabin_stop_stall_id: this.stallId(a.cabin_stop_stall_id) };
  }
}
