// ============================================================================
// capacity: the words and numbers of the Capacity tab. How many cars the standard depot looks after on every day of a week,
// with charges and services that start within 30 minutes, measured in the research lab (otto-q-core
// lab/research/p4_max_throughput, capacity.json). A kind is a season: one fleet works all week, so its days are judged together.
//
// RESEARCH, NOT LIVE. Every number is a simulated day: a private copy of the production engine, with more cars than the
// live twin holds. Nothing in the engine reads it. This file only shapes what the tab draws, and draws nothing the lab
// did not measure: a missing value is MISSING, never a 0.
//
// Two sources, in this order:
//   1. the research feed (otto-q-core 0793, public.ottoq_research_feed): the finding whose slug is CAPACITY_SLUG carries
//      the table as metrics.capacity;
//   2. the reading bundled with the app (src/data/capacity.json), a committed copy of the lab's file.
// The tab says which one it drew and when it was read.
// ============================================================================
import type { ResearchFeed } from "@/lib/ottoTwin";
import { publicText } from "@/lib/publicNames";
import type { DayScore } from "@/lib/recordedDay";
import { MISSING } from "@/lib/research";

export const CAPACITY_SLUG = "p4-capacity-curve";

/** One kind of wait in one day: how many jobs, and the minutes each waited. `within` is the percent that waited 30 minutes or less. */
export interface Wait { n: number; avg: number | null; p95: number | null; max: number | null; within: number | null }
/** What the fleet's hours went on, in percent. Together 100. */
export type HourKind = "out" | "ready" | "charging" | "home" | "work" | "waiting" | "towed";
export interface CapacityLevel {
  fleet: number; run: string; seed: number | null;
  /** the day of the week, as "Saturday"; "" in a table that does not say. A run of a weekend is three days with one run id */
  day: string;
  /** the rules that differ from the usual ones, in words; "" for a day under the usual rules */
  arm: string;
  pass: boolean; fails_on: string[];
  /** a charge's wait counts from the gate, or from the minute the car first stood in the city with no charger free for it: `in_city` has those cars alone */
  charge: Wait | null; in_city: Wait | null; wash: Wait | null; bay: Wait | null;
  every_job_within: number | null;
  gate_to_ready: number | null; visits: number | null; visits_a_car: number | null;
  hours: Partial<Record<HourKind, number>>;
  /** of the car-hours that riders ask for up to 90% of the fleet; `all_riders_met` is of everything that they ask for */
  rider_hours_met: number | null; all_riders_met: number | null; posts_charging: number | null; miles_a_car: number | null;
  /** what the chargers gave the cars in the day, and the power of their highest quarter hour */
  mwh_a_day: number | null; peak_kw: number | null;
  rest_day: number | null; rest_night: number | null;
  /** the engine's reason for each visit: how many, and the average battery at the call. dayWords.whyHome splits them into charges and other work */
  why: NonNullable<DayScore["why"]>;
  /** the cars that came home only to charge: the middle battery at the call, the highest, and how many in 100 had more than 20% */
  to_charge: { n: number; median: number; most: number; over_20: number } | null;
}
/** One fleet size in the lab's fast model: `days` days, each with other chances, and how many of them met the standard. The waits are those of the average day. */
export interface ChanceSize {
  fleet: number; days: number; days_pass: number; pass: boolean;
  avg: number | null; p95: number | null; max: number | null; within: number | null;
  /** the longest wait in all of the days; `max` is the longest wait of an average day */
  longest: number | null;
  /** the same days by day of the week, Monday first; empty in a table that does not split them */
  week: WeekDay[];
}
export interface WeekDay { day: string; days: number; days_pass: number; avg: number | null; within: number | null }
export interface CapacityDay {
  kind: string; air_c: number | null;
  /** the largest fleet tested that met the standard, and the next size tested, which did not */
  largest: number | null; first_that_fails: number | null;
  /** the largest fleet that meets it in the fast model. It stands alone until the full twin has played the season at that size */
  fast: number | null;
  /** the largest fleet tested, up to `largest`, at which fewer than 1 car a day waited longer than the standard for a charger, a wash or a service bay */
  few: number | null;
  /** each fleet size under the usual rules, judged on all its days together */
  sizes: { fleet: number; pass: boolean }[];
  /** the fast model's days, smallest fleet first; empty in a table from before it had any */
  chance: ChanceSize[];
  /** the service bays over all days of the kind: the jobs that came by themselves (repairs, tires, upkeep that was due), and `planned`, the upkeep
   *  that OTTO-Q did early in an empty bay. That upkeep never waits, so the lab keeps it out of `n` and `within` */
  bay: { n: number; within: number | null; max: number | null; planned: number | null } | null;
  levels: CapacityLevel[];
}
/** The service bays at one fleet size: `jobs` a day come by themselves, `late` percent of them wait over the standard. `jobs` null: the bays cannot keep up. */
export interface BaySize { fleet: number; late: number; avg: number | null; jobs: number | null; busy: number | null }
/** One day has too few service-bay jobs to judge the bays, so the lab calculates many days of the bays alone. `largest`: the fleet at which they reach the limit on
 *  the average day of the week, and `saturday`: the same on a Saturday alone, which has more jobs. */
export interface Bays { days: number; largest: number | null; saturday: number | null; sizes: BaySize[] }
/** Many cars called home in the same minute, on top of a normal day. */
export interface SurgePoint { run: string; fleet: number; cars: number; avg: number | null; p95: number | null; max: number | null; within: number | null }
/** One day of the full twin with a transformer that failed, and the same day without the failure. */
export interface Outage {
  run: string; fleet: number; from: string; to: string; posts_stopped: number;
  /** true when the day ran under an older set of the lab's rules than the days of the table */
  older: boolean;
  with: OutageDay; without: OutageDay;
}
/** `meets` is the lab's written standard: on a very cold day the riders' mark is 97% of what the same cars could give them with a charger each. `rain_mm`: null on a dry day. */
export interface HardDay { run: string; day: string; fleet: number; air_c: number; rain_mm: number | null; meets: boolean; n: number | null; within: number | null; max: number | null }
export interface SafeSize { fleet: number; cases: number; of: number }
export interface YearSize { fleet: number; days_pct: number; within: number | null; months: number[] }
/** One fleet under contract for the whole year: on how many days a year it misses the standard, under the rules as they are and with the plan for cold days, null where the table has no count. `plus5` and `plus10`: the plan, and that many chargers more.
 *  What the average of a year hides, under the rules as they are and with the plan: `january` is the percent of its days that meet the standard, and how many a year do not. `weakest` is the day of the week that meets it least often */
export interface AllYearSize {
  fleet: number; now: number | null; plan: number | null; plus5: number | null; plus10: number | null;
  january: { now: JanuaryDays | null; plan: JanuaryDays | null };
  weakest: { now: DayShare | null; plan: DayShare | null };
}
export interface JanuaryDays { pct: number; missed: number }
export interface DayShare { day: string; pct: number }
/** One freezing day of the full twin: the same cars and the same weather, without and with the plan for cold days */
export interface FreezingDay { run: string; fleet: number; air_c: number; charges: number; within: number; longest: number; visits: number | null }
export interface AllYear {
  years: number;
  /** the largest fleet that misses at most `mark` days a year in the middle one of the cases with wrong inputs, with the plan for cold days; null while those cases are not counted */
  size: number | null; mark: number;
  /** days a year whose average is under 0 °C */
  freezing: number | null;
  /** the plan for cold days, in force on days whose average is under `under_c`. `evening`: its early calls begin in the evening before such a day. `agreed`: false while it is only a proposal */
  plan: { under_c: number; early_pct: number; charge_pct: number; days: number; evening: boolean; agreed: boolean };
  sizes: AllYearSize[];
  /** the same days a year when every uncertain input is off at the same time, with the plan; `now`: the same cases under the rules as they are, null where the table does not have them */
  sure: { sets: number; rows: { fleet: number; middle: number; one_in_ten: number; most: number; now: { middle: number; one_in_ten: number } | null }[] } | null;
  /** personal cars that live at the depot beside `fleet` robotaxis, with the plan. `away`: the robotaxis that find no place at night and stand in another lot */
  personal: { fleet: number; rows: { cars: number; missed: number; a_night: number; same_night: number; away: number | null }[] } | null;
  /** the robotaxis of `size` that stand in another lot at night, with no personal car at the depot: on an average night, and the number that 1 night in 20 goes over; and the places of the depot */
  parking: { places: number; away: number; one_in_20: number } | null;
  twin: { now: FreezingDay; plan: FreezingDay } | null;
}
export interface OutageDay { avg: number | null; max: number | null; within: number | null; rider_hours_met: number | null }
/** OTTO-Q can call a car for a charge from `earliest` percent down, and calls it at once at `latest`; with `works_on` the car then works until a charger is about to open.
 *  `rule`: the window that the rest of the table uses. `largest`: one for each kind, null when no size played met the standard. `visits`: a car a day, in the first kind.
 *  `near`: on one exact number, every larger fleet up to the one of the rule can miss the standard by only a little: from `least` to `most` cars, on `from` to `to` of 100 such days in the first kind */
export interface ReturnWindow {
  latest: number; earliest: number; works_on: boolean; rule: boolean; largest: (number | null)[]; visits: number | null;
  near: { least: number; most: number; day: string; from: number; to: number } | null;
}

/** One fleet on the same weeks for each way to call the cars home: how many of the weeks meet the standard on the day of the week that is the hardest without the planner. */
export interface PlanDay { fleet: number; weeks: number; name: string; planner: number; simple: number; never: number }

export interface Capacity {
  read_at: string; standard_min: number; pass_pct: number;
  /** the percent of the car-hours riders ask for by day that they must get, or null in a table that does not say */
  riders_pct: number | null;
  /** the minutes of the average drive home, which come before the time that the standard counts */
  drive_home: number | null;
  site: { posts: number; wash_bays: number; service_bays: number } | null;
  days: CapacityDay[]; surge: SurgePoint[]; bays: Bays | null; assumes: string[];
  /** the largest fleet that meets the standard on every kind of day of a mild week */
  week: number | null;
  /** how near the limit `week` is, on all the weeks that the fast model ran to judge the sizes there: on the hardest day of the week, 1 in `one_in` does not meet the standard.
   *  `under`: the next smaller size, null when it met the standard on each of those days. `over`: the next larger one that was played on all those weeks */
  edge: { weeks: number; day: string; one_in: number; under: { fleet: number; one_in: number } | null; over: { fleet: number; one_in: number } | null; week: { fleet: number; days: WeekDay[] }[] } | null;
  /** The largest fleet for the week when the minutes of the drive back to the riders count too, or null when that is not smaller or was not played. */
  way_back: number | null;
  /** while nobody has measured the inputs at a real depot: the size to plan with meets the standard in at least half of the cases of `range`, the size to promise in at least 9 of 10 */
  plan_with: SafeSize | null;
  promise: SafeSize | null;
  /** the size to which one small error is enough to lower the most: any one of `also_if`. No error lowers it when `also_if` is empty */
  margin: { fleet: number; also_if: string[] } | null;
  /** Nashville years in the fast model, and the percent of their days on which each fleet size meets the standard. `within`: the percent of all charges that
   *  start within the standard. `months`: the percent of the days of each month, January first; empty in a table that does not split them */
  year: { days: number; years: number; sizes: YearSize[] } | null;
  /** one size for the whole year, which is what a contract names; null in a table that does not have it */
  all_year: AllYear | null;
  /** the largest fleet for a mild week when every uncertain input is off at the same time: `between` of the cases give `low` to `high`, null in a table that does not count them.
   *  `held`: in how many of the cases each fleet meets the standard */
  range: { sets: number; low: number; middle: number; high: number; between: number | null; held: { fleet: number; cases: number }[]; inputs: { input: string; moves: number }[] } | null;
  /** for each fleet size, the most cars that can come home in one minute with `pass_pct` percent of them at a charger within the standard; 0 for fewer than the least tried */
  at_once: { days: number; least: number; most: { fleet: number; cars: number }[] } | null;
  /** the same at the hour of the day that has the least room, for the fleet of `week`: `cars` 0 for fewer than `least` */
  worst_hour: { hours: number; least: number; days: { day: string; cars: number }[] } | null;
  /** days of the full twin in air far from the usual air of their season. They count for no size */
  hard: HardDay[];
  outage: Outage[];
  /** a failure on the evening of a mild day, in the fast model: the largest fleet that still meets the standard, null when none tested does. `least` and `most`: the sizes tested */
  broken: { what: string; days: number; holds: number | null; least: number; most: number }[];
  /** the largest fleet that meets the standard for each way of calling a car home, on one kind of day; the depot, the cars and the riders are the same.
   *  `never`: the largest when OTTO-Q calls no car early. `others`: the count of `day` for other fleets */
  planning: { kind: string; days: number; steps: { what: string; largest: number }[]; day: PlanDay | null; never: number | null; others: PlanDay[] } | null;
  /** the battery at which cars come home for a charge: the largest fleet in each of `kinds` if every car used one window. The owner of a car decides */
  returns: { kinds: string[]; rows: ReturnWindow[] } | null;
  /** the largest fleet for a mild week with other kinds of car; `least`: where one line stands for several kinds, the smallest of their fleets */
  kinds_of_car: { what: string; least: number | null; largest: number }[];
}

// ── reading ──────────────────────────────────────────────────────────────────
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** The lab's own words as the page draws them: each product by its public name, and a date in words (the lab writes 2027-01-02, the page "January 2, 2027"). */
const words = (text: string): string => publicText(text).replace(/\b(20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/g, (_, y: string, m: string, d: string) => `${MONTHS[Number(m) - 1]} ${Number(d)}, ${y}`);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map(words) : []);

const HOUR_KINDS: readonly HourKind[] = ["out", "ready", "charging", "home", "work", "waiting", "towed"];

function readWait(v: unknown): Wait | null {
  if (!isObj(v)) return null;
  const n = num(v.n);
  return n === null ? null : { n, avg: num(v.avg), p95: num(v.p95), max: num(v.max), within: num(v.within) };
}

function readLevel(v: Obj): CapacityLevel | null {
  const fleet = num(v.fleet), run = str(v.run);
  if (fleet === null || !run || typeof v.pass !== "boolean") return null;
  const h = isObj(v.hours) ? v.hours : {}, hours: CapacityLevel["hours"] = {};
  for (const k of HOUR_KINDS) { const x = num(h[k]); if (x !== null) hours[k] = x; }
  return {
    fleet, run, seed: num(v.seed), day: str(v.day) ?? "", arm: publicText(str(v.arm) ?? ""), pass: v.pass, fails_on: strs(v.fails_on),
    charge: readWait(v.charge), in_city: readWait(v.in_city), wash: readWait(v.wash), bay: readWait(v.bay), every_job_within: num(v.every_job_within),
    gate_to_ready: num(v.gate_to_ready), visits: num(v.visits), visits_a_car: num(v.visits_a_car), hours,
    rider_hours_met: num(v.rider_hours_met), all_riders_met: num(v.all_riders_met), posts_charging: num(v.posts_charging), miles_a_car: num(v.miles_a_car),
    mwh_a_day: num(v.mwh_a_day), peak_kw: num(v.peak_kw), rest_day: num(v.rest_day), rest_night: num(v.rest_night),
    why: readWhy(v.why), to_charge: readToCharge(v.called_to_charge),
  };
}

function readWhy(v: unknown): CapacityLevel["why"] {
  return Object.fromEntries(Object.entries(isObj(v) ? v : {}).flatMap(([k, x]) => {
    const visits = isObj(x) ? num(x.visits) : null;
    return visits === null || !isObj(x) ? [] : [[k, { visits, battery_at_call: num(x.battery_at_call) }]];
  }));
}
function readToCharge(v: unknown): CapacityLevel["to_charge"] {
  if (!isObj(v)) return null;
  const n = num(v.n), median = num(v.median), most = num(v.most), over_20 = num(v.over_20_pct);
  return n === null || median === null || most === null || over_20 === null ? null : { n, median, most, over_20 };
}

function readBays(v: unknown): Bays | null {
  if (!isObj(v)) return null;
  const days = num(v.days), sizes = list(v.sizes).flatMap((x) => {
    const fleet = num(x.fleet), late = num(x.late_pct);
    return fleet === null || late === null ? [] : [{ fleet, late, avg: num(x.avg), jobs: num(x.jobs_a_day), busy: num(x.busy_pct) }];
  });
  return days === null || !sizes.length ? null : { days, largest: num(v.largest), saturday: isObj(v.saturday) ? num(v.saturday.largest) : null, sizes: sizes.sort((a, b) => a.fleet - b.fleet) };
}

function readChance(v: unknown): ChanceSize[] {
  return list(v).flatMap((x) => {
    const fleet = num(x.fleet), days = num(x.days), days_pass = num(x.days_pass);
    return fleet === null || days === null || days_pass === null || typeof x.pass !== "boolean" ? []
      : [{ fleet, days, days_pass, pass: x.pass, avg: num(x.avg), p95: num(x.p95), max: num(x.max), within: num(x.within), longest: num(x.longest_any_day), week: readWeek(x.week) }];
  }).sort((a, b) => a.fleet - b.fleet);
}

export const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
function readWeek(v: unknown): WeekDay[] {
  if (!isObj(v)) return [];
  return WEEK.flatMap((day) => {
    const x = v[day.toLowerCase()], days = isObj(x) ? num(x.days) : null, days_pass = isObj(x) ? num(x.days_pass) : null;
    return !isObj(x) || days === null || days_pass === null ? [] : [{ day, days, days_pass, avg: num(x.avg), within: num(x.within) }];
  });
}

function readSafe(v: unknown): SafeSize | null {
  const fleet = isObj(v) ? num(v.fleet) : null, cases = isObj(v) ? num(v.cases) : null, of = isObj(v) ? num(v.of) : null;
  return !fleet || !cases || !of ? null : { fleet, cases, of };
}

function readMargin(v: unknown): Capacity["margin"] {
  const fleet = isObj(v) ? num(v.fleet) : null;
  return !isObj(v) || !fleet ? null : { fleet, also_if: strs(v.also_if) };
}

function readYear(v: unknown): Capacity["year"] {
  if (!isObj(v)) return null;
  const days = num(v.days), sizes = list(v.sizes).flatMap((x) => {
    const fleet = num(x.fleet), days_pct = num(x.days_pct), by = isObj(x.months_pct) ? x.months_pct : {};
    const months = Array.from({ length: 12 }, (_, i) => num(by[String(i + 1)])).filter((m): m is number => m !== null);
    return fleet === null || days_pct === null ? [] : [{ fleet, days_pct, within: num(x.within), months: months.length === 12 ? months : [] }];
  });
  return days === null || !sizes.length ? null : { days, years: num(v.years) ?? 1, sizes: sizes.sort((a, b) => a.fleet - b.fleet) };
}

function readAllYear(v: unknown): AllYear | null {
  if (!isObj(v)) return null;
  const p = isObj(v.plan) ? v.plan : {}, under = isObj(v.days_a_year_under) ? v.days_a_year_under : {}, missed = (x: unknown) => (isObj(x) ? num(x.missed) : null);
  const years = num(v.years), under_c = num(p.under_c), early_pct = num(p.early_from_pct), charge_pct = num(p.charge_to_pct), days = num(p.days_a_year);
  const january = (x: unknown): JanuaryDays | null => {
    const j = isObj(x) && isObj(x.january) ? x.january : {}, pct = num(j.days_pct), miss = num(j.missed);
    return pct === null || miss === null ? null : { pct, missed: miss };
  };
  const weakest = (x: unknown): DayShare | null => {
    const by = isObj(x) && isObj(x.weekdays_pct) ? x.weekdays_pct : {}, all = WEEK.flatMap((day) => { const pct = num(by[day.toLowerCase()]); return pct === null ? [] : [{ day, pct }]; });
    return all.length < 7 ? null : all.reduce((a, b) => (b.pct < a.pct ? b : a));
  };
  const sizes = list(v.rows).flatMap((x) => {
    const fleet = num(x.fleet), now = missed(x.as_it_is), plan = missed(x.with_plan);
    return fleet === null || (now === null && plan === null) ? [] : [{
      fleet, now, plan, plus5: missed(x.with_plan_35), plus10: missed(x.with_plan_40),
      january: { now: january(x.as_it_is), plan: january(x.with_plan) }, weakest: { now: weakest(x.as_it_is), plan: weakest(x.with_plan) },
    }];
  }).sort((a, b) => a.fleet - b.fleet);
  const s = isObj(v.sure) ? v.sure : {}, sets = num(s.sets), drawn = list(s.rows).flatMap((x) => {
    const fleet = num(x.fleet), middle = num(x.middle), one_in_ten = num(x.one_in_ten_over), most = num(x.most);
    return fleet === null || middle === null || one_in_ten === null || most === null ? [] : [{ with_plan: !!str(x.way)?.startsWith("with"), fleet, middle, one_in_ten, most }];
  });
  const cases = drawn.filter((x) => x.with_plan).map(({ fleet, middle, one_in_ten, most }) => {
    const n = drawn.find((x) => !x.with_plan && x.fleet === fleet);
    return { fleet, middle, one_in_ten, most, now: n ? { middle: n.middle, one_in_ten: n.one_in_ten } : null };
  }).sort((a, b) => a.fleet - b.fleet);
  const g = isObj(v.personal) ? v.personal : {}, beside = num(g.fleet), personal = list(g.rows).flatMap((x) => {
    const cars = num(x.cars), miss = num(x.missed), a_night = num(x.charges_a_night), same_night = num(x.same_night_pct);
    return cars === null || miss === null || a_night === null || same_night === null ? [] : [{ cars, missed: miss, a_night, same_night, away: num(x.parked_away) }];
  }).sort((a, b) => a.cars - b.cars);
  const day = (x: unknown): FreezingDay | null => {
    const run = isObj(x) ? str(x.run) : null, [fleet, air_c, charges, within, longest] = ["fleet", "air_c", "charges", "within", "longest"].map((k) => (isObj(x) ? num(x[k]) : null));
    return !isObj(x) || !run || fleet === null || air_c === null || charges === null || within === null || longest === null ? null : { run, fleet, air_c, charges, within, longest, visits: num(x.visits) };
  };
  const t = isObj(v.twin) ? v.twin : {}, now = day(t.as_it_is), plan = day(t.with_plan);
  const k = isObj(v.parking) ? v.parking : {}, places = num(k.places), away = num(k.most_a_night), one_in_20 = num(k.one_night_in_20_over);
  return years === null || under_c === null || early_pct === null || charge_pct === null || days === null || !sizes.length ? null : {
    years, size: num(v.size), mark: num(v.mark_days) ?? 7, freezing: num(under["0"]), plan: { under_c, early_pct, charge_pct, days, evening: p.from_the_evening_before === true, agreed: p.agreed === true }, sizes,
    sure: sets === null || !cases.length ? null : { sets, rows: cases }, personal: beside === null || !personal.length ? null : { fleet: beside, rows: personal }, parking: places === null || away === null || one_in_20 === null ? null : { places, away, one_in_20 }, twin: now && plan ? { now, plan } : null,
  };
}

function readEdge(v: unknown, week: number | null): Capacity["edge"] {
  if (!isObj(v) || week === null) return null;
  const weeks = num(v.weeks), day = str(v.day), rows = list(v.rows).flatMap((x) => {
    // from the counts where the table has them: the percent is rounded, and near 100 that moves the answer
    const fleet = num(x.fleet), met = num(x.held), pct = num(x.held_pct), missed = met !== null && weeks !== null ? (weeks - met) / weeks : pct !== null ? (100 - pct) / 100 : null;
    return fleet === null || missed === null || missed <= 0 ? [] : [{ fleet, one_in: Math.round(1 / missed) }];
  }).sort((a, b) => a.fleet - b.fleet);
  const byDay = list(v.rows).flatMap((x) => {
    const fleet = num(x.fleet), by = isObj(x.by_day) ? x.by_day : {};
    const days = WEEK.flatMap((d) => { const met = num(by[d.toLowerCase()]); return met === null || weeks === null ? [] : [{ day: d, days: weeks, days_pass: met, avg: null, within: null }]; });
    return fleet === null || days.length !== 7 ? [] : [{ fleet, days }];
  });
  const at = rows.find((r) => r.fleet === week);
  return weeks === null || !day || !at ? null
    : { weeks, day: day.charAt(0).toUpperCase() + day.slice(1), one_in: at.one_in, under: rows.filter((r) => r.fleet < week).pop() ?? null, over: rows.find((r) => r.fleet > week) ?? null, week: byDay };
}

function readWayBack(v: unknown, week: number | null): number | null {
  const fleet = isObj(v) ? num(list(v.rows).find((x) => str(x.what)?.startsWith("a car drives to the riders first"))?.largest) : null;
  return fleet !== null && week !== null && fleet < week ? fleet : null;
}

function readRange(v: unknown): Capacity["range"] {
  if (!isObj(v)) return null;
  const sets = num(v.sets), low = num(v.low), middle = num(v.middle), high = num(v.high);
  const inputs = list(v.inputs).flatMap((x) => { const input = str(x.input), moves = num(x.moves); return !input || moves === null ? [] : [{ input: publicText(input), moves }]; });
  const held = list(v.held).flatMap((x) => { const fleet = num(x.fleet), cases = num(x.cases); return fleet === null || cases === null ? [] : [{ fleet, cases }]; }).sort((a, b) => a.fleet - b.fleet);
  return sets === null || low === null || middle === null || high === null ? null : { sets, low, middle, high, between: num(v.between), held, inputs: inputs.sort((a, b) => Math.abs(b.moves) - Math.abs(a.moves)) };
}

function readAtOnce(v: unknown): Capacity["at_once"] {
  if (!isObj(v)) return null;
  const days = num(v.days), tried = list(v.rows).flatMap((x) => num(x.cars) ?? []), most = list(v.most).flatMap((x) => {
    const fleet = num(x.fleet), cars = num(x.cars);
    return fleet === null || cars === null ? [] : [{ fleet, cars }];
  });
  return days === null || !most.length || !tried.length ? null : { days, least: Math.min(...tried), most: most.sort((a, b) => a.fleet - b.fleet) };
}

function readWorstHour(v: unknown, week: number | null): Capacity["worst_hour"] {
  if (!isObj(v) || week === null) return null;
  const hours = new Set(list(v.rows).flatMap((x) => num(x.hour) ?? [])).size, tried = (Array.isArray(v.tried) ? v.tried : []).flatMap((x) => num(x) ?? []);
  const days = list(v.least).flatMap((x) => { const day = str(x.day), cars = num(x.within_30); return num(x.fleet) !== week || !day || cars === null ? [] : [{ day: publicText(day.charAt(0).toUpperCase() + day.slice(1)), cars }]; });
  return !hours || !tried.length || !days.length ? null : { hours, least: Math.min(...tried), days };
}

function readOutage(v: unknown, rules: number | null): Outage[] {
  const side = (x: unknown): OutageDay | null => (isObj(x) ? { avg: num(x.avg), max: num(x.max), within: num(x.within), rider_hours_met: num(x.rider_hours_met) } : null);
  return list(v).flatMap((x) => {
    const run = str(x.run), fleet = num(x.fleet), from = str(x.from), to = str(x.to), posts_stopped = num(x.posts_stopped), a = side(x.with), b = side(x.without);
    const own = num(x.rules);
    return !run || fleet === null || !from || !to || posts_stopped === null || !a || !b ? [] : [{ run, fleet, from, to, posts_stopped, older: own !== null && rules !== null && own < rules, with: a, without: b }];
  });
}

function readHard(v: unknown): HardDay[] {
  return list(v).flatMap((x) => {
    const run = str(x.run), day = str(x.day), fleet = num(x.fleet), air_c = num(x.air_c), charge = readWait(x.charge), rain = isObj(x.drives_home) ? num(x.drives_home.rain_mm) : null;
    const meets = typeof x.holds === "boolean" ? x.holds : x.pass;
    return !run || !day || fleet === null || air_c === null || typeof meets !== "boolean" || str(x.arm) ? []
      : [{ run, day, fleet, air_c, rain_mm: rain !== null && rain >= 1 ? rain : null, meets, n: charge?.n ?? null, within: charge?.within ?? null, max: charge?.max ?? null }];
  }).sort((a, b) => a.air_c - b.air_c);
}

function readBroken(v: unknown): Capacity["broken"] {
  return list(v).flatMap((x) => {
    const what = str(x.what), days = num(x.days), sizes = list(x.rows).flatMap((r) => num(r.fleet) ?? []);
    return !what || days === null || !sizes.length ? [] : [{ what: publicText(what), days, holds: num(x.holds) || null, least: Math.min(...sizes), most: Math.max(...sizes) }];
  });
}

/** The day of the week on which one fleet misses the standard most often without the planner, and how often each way meets it on that day. */
function readPlanDay(v: unknown): PlanDay | null {
  const o = isObj(v) ? v : {}, fleet = num(o.fleet), weeks = num(o.weeks);
  const by = (way: string) => list(o.rows).filter((x) => x.way === way).flatMap((x) => (isObj(x.days_pass) ? Object.entries(x.days_pass) : [])).flatMap(([k, n]) => (typeof n === "number" ? [[k, n] as const] : []));
  const without = by("never early"), name = [...without].sort((a, b) => a[1] - b[1])[0]?.[0];
  const on = (way: string) => by(way).find(([k]) => k === name)?.[1], planner = on("planner"), simple = on("simple"), never = on("never early");
  return !fleet || !weeks || !name || planner === undefined || simple === undefined || never === undefined ? null : { fleet, weeks, name: publicText(name.charAt(0).toUpperCase() + name.slice(1)), planner, simple, never };
}

function readPlanning(v: unknown): Capacity["planning"] {
  if (!isObj(v)) return null;
  const kind = str(v.kind), rows = list(v.steps), steps = rows.flatMap((x) => {
    const what = str(x.what), largest = num(x.largest);
    return !what || !largest ? [] : [{ what: words(what), largest }];
  });
  return !kind || !steps.length ? null : {
    kind: publicText(kind), days: Math.min(...rows.map((x) => num(x.days) ?? 0)), steps, day: readPlanDay(v.by_day), never: num(rows.find((x) => x.way === "never early")?.largest),
    others: list(isObj(v.by_day) ? v.by_day.other_fleets : null).flatMap((x) => readPlanDay(x) ?? []),
  };
}

function readNear(v: unknown): ReturnWindow["near"] {
  const o = isObj(v) ? v : {}, day = str(o.day), least = num(o.least), most = num(o.most), from = num(o.from_100), to = num(o.to_100);
  return !day || least === null || most === null || from === null || to === null ? null : { least, most, day: day.charAt(0).toUpperCase() + day.slice(1), from, to };
}
function readReturns(v: unknown): Capacity["returns"] {
  const all = isObj(v) ? list(v.rows) : [], kinds = isObj(all[0]?.seasons) ? Object.keys(all[0].seasons) : [];
  const rows = all.flatMap((x) => {
    const latest = num(x.latest), earliest = num(x.earliest), by = isObj(x.seasons) ? x.seasons : {}, of = kinds.map((k) => (isObj(by[k]) ? (by[k] as Obj) : {}));
    const largest = of.map((s) => num(s.largest));
    return latest === null || earliest === null || largest.every((n) => n === null) ? [] : [{ latest, earliest, works_on: !!str(x.also), rule: x.rule === true, largest, visits: num(of[0]?.visits), near: readNear(x.just_misses) }];
  });
  // the rule of the table is in it, and there is something to compare it with
  return rows.length < 2 || !rows.some((r) => r.rule) ? null : { kinds: kinds.map(publicText), rows: rows.sort((a, b) => a.latest - b.latest || a.earliest - b.earliest || Number(a.works_on) - Number(b.works_on)) };
}

function readDay(v: Obj): CapacityDay | null {
  const kind = str(v.kind), levels = list(v.levels).map(readLevel).filter((x): x is CapacityLevel => x !== null), chance = readChance(v.chance);
  if (!kind || !(levels.length + chance.length)) return null;
  const b = isObj(v.bay) ? v.bay : {}, n = num(b.n);
  return {
    kind: publicText(kind), air_c: num(v.air_c), largest: num(v.largest), first_that_fails: num(v.first_that_fails), fast: num(v.holds_in_the_fast_model), few: num(v.few), levels, chance,
    sizes: list(v.sizes).flatMap((x) => { const fleet = num(x.fleet); return fleet === null || typeof x.pass !== "boolean" ? [] : [{ fleet, pass: x.pass }]; }),
    bay: n === null ? null : { n, within: num(b.within), max: num(b.max), planned: num(b.planned) },
  };
}

/** The lab's table from whatever JSON carried it, or null when it holds no day to draw. Never throws. */
export function readCapacity(v: unknown): Capacity | null {
  if (!isObj(v)) return null;
  const read_at = str(v.read_at), days = list(v.days).map(readDay).filter((d): d is CapacityDay => d !== null);
  if (!read_at || !days.length) return null;
  const s = isObj(v.site) ? v.site : {}, posts = num(s.posts), wash_bays = num(s.wash_bays), service_bays = num(s.service_bays);
  const week = isObj(v.week) ? num(v.week.largest) : null, home = isObj(v.home) ? num(v.home.avg) : null;
  return {
    read_at, days, standard_min: num(v.standard_min) ?? 30, pass_pct: num(v.pass_pct) ?? 95, riders_pct: num(v.riders_pct), drive_home: home === null ? null : Math.round(home), assumes: strs(v.assumes), bays: readBays(v.bays),
    week, edge: readEdge(v.all_weeks, week), way_back: readWayBack(v.easy, week), plan_with: readSafe(v.plan_with), promise: readSafe(v.promise), margin: readMargin(v.margin), year: readYear(v.year), all_year: readAllYear(v.all_year), range: readRange(v.range), at_once: readAtOnce(v.at_once), worst_hour: readWorstHour(v.any_hour, week),
    outage: readOutage(v.outage, num(v.rules)), hard: readHard(v.other_air),
    broken: readBroken(v.when_broken), planning: readPlanning(v.planning), returns: readReturns(v.returns),
    kinds_of_car: list(isObj(v.kinds_of_car) ? v.kinds_of_car.rows : null).flatMap((x) => { const what = str(x.what), largest = num(x.largest); return !what || largest === null ? [] : [{ what: words(what), least: num(x.least), largest }]; }),
    site: posts === null || wash_bays === null || service_bays === null ? null : { posts, wash_bays, service_bays },
    surge: list(v.surge).flatMap((x) => {
      const fleet = num(x.fleet), cars = num(x.cars), run = str(x.run);
      return fleet === null || cars === null || !run ? [] : [{ run, fleet, cars, avg: num(x.avg), p95: num(x.p95), max: num(x.max), within: num(x.within) }];
    }).sort((a, b) => a.cars - b.cars),
  };
}

/** The table the research feed carries (the CAPACITY_SLUG finding's metrics.capacity), or null. */
export function capacityFromFeed(feed: ResearchFeed | null | undefined): Capacity | null {
  const f = feed?.findings.find((x) => x.slug === CAPACITY_SLUG);
  return f ? readCapacity((f.metrics as Obj).capacity) : null;
}

// ── words ────────────────────────────────────────────────────────────────────
export const numText = (x: number | null | undefined, unit = ""): string =>
  typeof x !== "number" || !Number.isFinite(x) ? MISSING : `${x.toLocaleString("en-US", { maximumFractionDigits: 1 })}${unit}`;
export const carsText = (n: number | null): string => (n === null ? MISSING : `${n.toLocaleString("en-US")} ${n === 1 ? "car" : "cars"}`);

/** A share of days as a whole percent, rounded down: 100% means each of them, and no share looks as if it met a mark that it missed. */
export const wholePercent = (x: number): string => `${Math.floor(x + 1e-9)}%`;
/** Two misses in 5,000 are not "100%". */
export const percentText = (x: number | null | undefined): string => (typeof x === "number" && x > 99.94 && x < 100 ? "over 99.9%" : numText(x, "%"));

export const HOUR_LABEL: Readonly<Record<HourKind, string>> = {
  out: "Out, for riders", ready: "Ready at the depot", charging: "On a charger", home: "On the way home",
  work: "In a wash, a check or a repair", waiting: "Waits for a job", towed: "On a tow truck",
};
/** The share of the day a car can take a rider: out, or ready at the depot. */
export const availability = (l: CapacityLevel): number | null =>
  l.hours.out === undefined && l.hours.ready === undefined ? null : Math.round(((l.hours.out ?? 0) + (l.hours.ready ?? 0)) * 10) / 10;
/** What the hours went on, largest first, with nothing that rounds to 0. */
export const hourRows = (l: CapacityLevel): { kind: HourKind; pct: number }[] =>
  HOUR_KINDS.flatMap((kind) => ((l.hours[kind] ?? 0) >= 0.05 ? [{ kind, pct: l.hours[kind]! }] : []));

/** The longest wait of a day over every kind of job. */
export const longestWait = (l: CapacityLevel): number | null => {
  const m = [l.charge, l.wash, l.bay].flatMap((w) => (typeof w?.max === "number" ? [w.max] : []));
  return m.length ? Math.max(...m) : null;
};

/** The longest wait for any job over every day of the full twin with the fleet that stands for the kind, and how many days those are. */
export function longestOfAll(d: CapacityDay): { days: number; fleet: number; min: number } | null {
  const head = headLevel(d), all = usualLevels(d).filter((l) => l.fleet === head?.fleet), m = all.flatMap((l) => longestWait(l) ?? []);
  return head && m.length ? { days: all.length, fleet: head.fleet, min: Math.max(...m) } : null;
}
/** The days under the usual rules, smallest fleet first. */
export const usualLevels = (d: CapacityDay): CapacityLevel[] => d.levels.filter((l) => !l.arm).sort((a, b) => a.fleet - b.fleet);
/** The day whose numbers stand for the kind: of the days with the largest fleet that met the standard, the one with the longest average wait. Else the smallest fleet tested. */
export const headLevel = (d: CapacityDay): CapacityLevel | null => {
  const u = usualLevels(d), at = u.filter((l) => l.fleet === d.largest);
  return at.length ? at.reduce((a, b) => ((b.charge?.avg ?? 0) > (a.charge?.avg ?? 0) ? b : a)) : u[0] ?? null;
};
/** The days of the full twin with the fleet and the day of the week of the head day: how many there are, their visits on average, and the average wait over all their charges. */
export function headDays(d: CapacityDay): { days: number; day: string; visits: number | null; wait: number | null } | null {
  const head = headLevel(d), all = usualLevels(d).filter((l) => l.fleet === head?.fleet && l.day === head?.day);
  const visits = all.flatMap((l) => l.visits ?? []), charges = all.flatMap((l) => (l.charge && l.charge.avg !== null ? [{ n: l.charge.n, avg: l.charge.avg }] : [])), n = charges.reduce((a, c) => a + c.n, 0);
  return !head ? null : {
    days: all.length, day: head.day, visits: visits.length ? Math.round(visits.reduce((a, b) => a + b, 0) / visits.length) : null,
    wait: n ? charges.reduce((a, c) => a + c.n * c.avg, 0) / n : null,
  };
}
/** One day of the full twin: a weekend's three days share their run id. */
export const levelKey = (l: CapacityLevel): string => `${l.run} ${l.day}`;
/** The fleet of the kind: what both instruments hold, or the fast model's answer while the full twin has not played the season. */
export const fleetOf = (d: CapacityDay): number | null => d.largest ?? d.fast;

export interface CurvePoint { fleet: number; avg: number | null; p95: number | null; max: number | null; pass: boolean }
/** One chart point for each fleet size. Two seeds of one size give the worse wait of the two; the lab judges the size on both together. */
export function curvePoints(d: CapacityDay): CurvePoint[] {
  const by = new Map<number, CurvePoint>();
  const worse = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));
  for (const l of usualLevels(d)) {
    const p = by.get(l.fleet);
    by.set(l.fleet, {
      fleet: l.fleet, pass: l.pass && (p?.pass ?? true), avg: worse(p?.avg ?? null, l.charge?.avg ?? null),
      p95: worse(p?.p95 ?? null, l.charge?.p95 ?? null), max: worse(p?.max ?? null, l.charge?.max ?? null),
    });
  }
  for (const z of d.sizes) { const p = by.get(z.fleet); if (p) p.pass = z.pass; }
  return [...by.values()];
}

/** The fast model's sizes for the chart: up to 50 cars past the size that fails, where the wait runs away. */
export const chanceCurve = (d: CapacityDay): ChanceSize[] => d.chance.filter((c) => d.first_that_fails === null || c.fleet <= d.first_that_fails + 50);
/** How many of the fast model's days a fleet size met the standard on, in words; "" when it did not run the size. */
export const daysMet = (d: CapacityDay, fleet: number | null): string => {
  const c = d.chance.find((x) => x.fleet === fleet);
  return c ? `${numText(c.days_pass)} of ${numText(c.days)} days` : "";
};
/** The day of the week that meets the standard least often at one fleet size, and null when every day of it does each time. */
export function weakestDay(c: ChanceSize | undefined): WeekDay | null {
  const w = (c?.week ?? []).filter((x) => x.days_pass < x.days);
  return w.length ? w.reduce((a, b) => (b.days_pass / b.days < a.days_pass / a.days ? b : a)) : null;
}
/** The sizes for the table of the week: the fleet that holds, the size below it, and the sizes up to 50 cars above it. `more`: all the weeks of the sizes at the edge. */
export const weekSizes = (d: CapacityDay, more: { fleet: number; days: WeekDay[] }[] = []): ChanceSize[] => {
  const at = fleetOf(d) ?? d.first_that_fails;
  return at === null ? [] : d.chance.filter((c) => c.week.length === 7 && c.fleet >= at - 25 && c.fleet <= at + 50)
    .map((c) => { const all = more.find((m) => m.fleet === c.fleet && m.days[0].days > c.week[0].days); return all ? { ...c, week: all.days } : c; });
};
/** The largest fleet that meets the standard on at least `pct` percent of the year's days, and that percent. */
export const yearFleet = (y: NonNullable<Capacity["year"]>, pct: number): { fleet: number; days_pct: number } | null =>
  y.sizes.filter((s) => s.days_pct >= pct).at(-1) ?? null;

/** The year by the test of the sizes for a week, each day of the week by itself: the largest fleet that passes it, with every smaller fleet of the table. Null when none does, or when the table does not split the days. */
export const strictYear = (y: AllYear, pct: number, way: "now" | "plan"): number | null => {
  const rows = y.sizes.flatMap((s) => { const w = s.weakest[way]; return w ? [{ fleet: s.fleet, pct: w.pct }] : []; }), bad = rows.findIndex((r) => r.pct < pct);
  return rows[(bad < 0 ? rows.length : bad) - 1]?.fleet ?? null;
};

/** Under other rules: the largest fleet that met the standard with each, or the smallest that did not, and on how many days of the full twin that stands. */
export function otherRules(d: CapacityDay): { arm: string; largest: number | null; failed: number | null; days: number }[] {
  const by = new Map<string, CapacityLevel[]>();
  for (const l of d.levels) if (l.arm) by.set(l.arm, [...(by.get(l.arm) ?? []), l]);
  return [...by].map(([arm, ls]) => {
    const failed = Math.min(...ls.filter((l) => !l.pass).map((l) => l.fleet)), ok = ls.filter((l) => l.pass && l.fleet < failed).map((l) => l.fleet);
    const largest = ok.length ? Math.max(...ok) : null, of = largest ?? failed;
    return { arm, largest, failed: Number.isFinite(failed) ? failed : null, days: ls.filter((l) => l.fleet === of).length };
  });
}
