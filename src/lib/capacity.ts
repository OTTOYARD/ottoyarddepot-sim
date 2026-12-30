// ============================================================================
// capacity: the words and numbers of the Capacity tab. How many cars the standard depot looks after in a day with no wait
// over 30 minutes, measured in the research lab (otto-q-core lab/research/p4_max_throughput, capacity.json).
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
import { MISSING } from "@/lib/research";

export const CAPACITY_SLUG = "p4-capacity-curve";

/** One kind of wait in one day: how many jobs, and the minutes each waited. `within` is the percent that waited 30 minutes or less. */
export interface Wait { n: number; avg: number | null; p95: number | null; max: number | null; within: number | null }
/** What the fleet's hours went on, in percent. Together 100. */
export type HourKind = "out" | "ready" | "charging" | "home" | "work" | "waiting" | "towed";
export interface CapacityLevel {
  fleet: number; run: string; seed: number | null;
  /** the rules that differ from the usual ones, in words; "" for a day under the usual rules */
  arm: string;
  pass: boolean; fails_on: string[];
  charge: Wait | null; wash: Wait | null; bay: Wait | null;
  every_job_within: number | null;
  gate_to_ready: number | null; visits: number | null; visits_a_car: number | null;
  hours: Partial<Record<HourKind, number>>;
  rider_hours_met: number | null; posts_charging: number | null; miles_a_car: number | null;
  /** what the chargers gave the cars in the day, and the power of their highest quarter hour */
  mwh_a_day: number | null; peak_kw: number | null;
  rest_day: number | null; rest_night: number | null;
}
/** One fleet size in the lab's fast model: `days` days, each with other chances, and how many of them met the standard. The waits are those of the average day. */
export interface ChanceSize {
  fleet: number; days: number; days_pass: number; pass: boolean;
  avg: number | null; p95: number | null; max: number | null;
}
export interface CapacityDay {
  kind: string; air_c: number | null;
  /** the largest fleet tested that met the standard, and the next size tested, which did not */
  largest: number | null; first_that_fails: number | null;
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
/** One day has too few service-bay jobs to judge the bays, so the lab calculates many days of the bays alone. `largest`: the fleet at which they reach the limit. */
export interface Bays { days: number; largest: number | null; sizes: BaySize[] }
/** Many cars called home in the same minute, on top of a normal day. */
export interface SurgePoint { run: string; fleet: number; cars: number; avg: number | null; p95: number | null; max: number | null; within: number | null }
/** One day of the full twin with a transformer that failed, and the same day without the failure. */
export interface Outage {
  run: string; fleet: number; from: string; to: string; posts_stopped: number;
  with: OutageDay; without: OutageDay;
}
export interface OutageDay { avg: number | null; max: number | null; within: number | null; rider_hours_met: number | null }
export interface Capacity {
  read_at: string; standard_min: number; pass_pct: number;
  site: { posts: number; wash_bays: number; service_bays: number } | null;
  days: CapacityDay[]; surge: SurgePoint[]; bays: Bays | null; assumes: string[];
  /** the largest fleet that meets the standard on every kind of day of a mild week */
  week: number | null;
  /** the days of one Nashville year in the fast model, and the percent of them on which each fleet size meets the standard */
  year: { days: number; sizes: { fleet: number; days_pct: number }[] } | null;
  /** for each fleet size, the most cars that can come home in one minute with `pass_pct` percent of them at a charger within the standard; 0 for fewer than the least tried */
  at_once: { days: number; least: number; most: { fleet: number; cars: number }[] } | null;
  outage: Outage[];
  /** a failure on the evening of a mild weekday, in the fast model: the largest fleet that still meets the standard, null when none tested does */
  broken: { what: string; days: number; holds: number | null; least: number }[];
  /** the largest fleet that meets the standard for each way of calling a car home, on one kind of day; the depot, the cars and the riders are the same */
  planning: { kind: string; days: number; steps: { what: string; largest: number }[] } | null;
}

// ── reading ──────────────────────────────────────────────────────────────────
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map(publicText) : []);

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
    fleet, run, seed: num(v.seed), arm: publicText(str(v.arm) ?? ""), pass: v.pass, fails_on: strs(v.fails_on),
    charge: readWait(v.charge), wash: readWait(v.wash), bay: readWait(v.bay), every_job_within: num(v.every_job_within),
    gate_to_ready: num(v.gate_to_ready), visits: num(v.visits), visits_a_car: num(v.visits_a_car), hours,
    rider_hours_met: num(v.rider_hours_met), posts_charging: num(v.posts_charging), miles_a_car: num(v.miles_a_car),
    mwh_a_day: num(v.mwh_a_day), peak_kw: num(v.peak_kw), rest_day: num(v.rest_day), rest_night: num(v.rest_night),
  };
}

function readBays(v: unknown): Bays | null {
  if (!isObj(v)) return null;
  const days = num(v.days), sizes = list(v.sizes).flatMap((x) => {
    const fleet = num(x.fleet), late = num(x.late_pct);
    return fleet === null || late === null ? [] : [{ fleet, late, avg: num(x.avg), jobs: num(x.jobs_a_day), busy: num(x.busy_pct) }];
  });
  return days === null || !sizes.length ? null : { days, largest: num(v.largest), sizes: sizes.sort((a, b) => a.fleet - b.fleet) };
}

function readChance(v: unknown): ChanceSize[] {
  return list(v).flatMap((x) => {
    const fleet = num(x.fleet), days = num(x.days), days_pass = num(x.days_pass);
    return fleet === null || days === null || days_pass === null || typeof x.pass !== "boolean" ? []
      : [{ fleet, days, days_pass, pass: x.pass, avg: num(x.avg), p95: num(x.p95), max: num(x.max) }];
  }).sort((a, b) => a.fleet - b.fleet);
}

function readYear(v: unknown): Capacity["year"] {
  if (!isObj(v)) return null;
  const days = num(v.days), sizes = list(v.sizes).flatMap((x) => {
    const fleet = num(x.fleet), days_pct = num(x.days_pct);
    return fleet === null || days_pct === null ? [] : [{ fleet, days_pct }];
  });
  return days === null || !sizes.length ? null : { days, sizes: sizes.sort((a, b) => a.fleet - b.fleet) };
}

function readAtOnce(v: unknown): Capacity["at_once"] {
  if (!isObj(v)) return null;
  const days = num(v.days), tried = list(v.rows).flatMap((x) => num(x.cars) ?? []), most = list(v.most).flatMap((x) => {
    const fleet = num(x.fleet), cars = num(x.cars);
    return fleet === null || cars === null ? [] : [{ fleet, cars }];
  });
  return days === null || !most.length || !tried.length ? null : { days, least: Math.min(...tried), most: most.sort((a, b) => a.fleet - b.fleet) };
}

function readOutage(v: unknown): Outage[] {
  const side = (x: unknown): OutageDay | null => (isObj(x) ? { avg: num(x.avg), max: num(x.max), within: num(x.within), rider_hours_met: num(x.rider_hours_met) } : null);
  return list(v).flatMap((x) => {
    const run = str(x.run), fleet = num(x.fleet), from = str(x.from), to = str(x.to), posts_stopped = num(x.posts_stopped), a = side(x.with), b = side(x.without);
    return !run || fleet === null || !from || !to || posts_stopped === null || !a || !b ? [] : [{ run, fleet, from, to, posts_stopped, with: a, without: b }];
  });
}

function readBroken(v: unknown): Capacity["broken"] {
  return list(v).flatMap((x) => {
    const what = str(x.what), days = num(x.days), sizes = list(x.rows).flatMap((r) => num(r.fleet) ?? []);
    return !what || days === null || !sizes.length ? [] : [{ what: publicText(what), days, holds: num(x.holds) || null, least: Math.min(...sizes) }];
  });
}

function readPlanning(v: unknown): Capacity["planning"] {
  if (!isObj(v)) return null;
  const kind = str(v.kind), rows = list(v.steps), steps = rows.flatMap((x) => {
    const what = str(x.what), largest = num(x.largest);
    return !what || largest === null ? [] : [{ what: publicText(what), largest }];
  });
  return !kind || !steps.length ? null : { kind: publicText(kind), days: Math.max(...rows.map((x) => num(x.days) ?? 0)), steps };
}

function readDay(v: Obj): CapacityDay | null {
  const kind = str(v.kind), levels = list(v.levels).map(readLevel).filter((x): x is CapacityLevel => x !== null);
  if (!kind || !levels.length) return null;
  const b = isObj(v.bay) ? v.bay : {}, n = num(b.n);
  return {
    kind: publicText(kind), air_c: num(v.air_c), largest: num(v.largest), first_that_fails: num(v.first_that_fails), few: num(v.few), levels, chance: readChance(v.chance),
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
  return {
    read_at, days, standard_min: num(v.standard_min) ?? 30, pass_pct: num(v.pass_pct) ?? 95, assumes: strs(v.assumes), bays: readBays(v.bays),
    week: isObj(v.week) ? num(v.week.largest) : null, year: readYear(v.year), at_once: readAtOnce(v.at_once), outage: readOutage(v.outage),
    broken: readBroken(v.when_broken), planning: readPlanning(v.planning),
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

/** The days under the usual rules, smallest fleet first. */
export const usualLevels = (d: CapacityDay): CapacityLevel[] => d.levels.filter((l) => !l.arm).sort((a, b) => a.fleet - b.fleet);
/** The day whose numbers stand for the kind: the largest fleet that met the standard, else the smallest one tested. */
export const headLevel = (d: CapacityDay): CapacityLevel | null => {
  const u = usualLevels(d);
  return u.find((l) => l.fleet === d.largest) ?? u[0] ?? null;
};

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
  return c ? `${c.days_pass} of ${c.days} days` : "";
};
/** The largest fleet that meets the standard on at least `pct` percent of the year's days, and that percent. */
export const yearFleet = (y: NonNullable<Capacity["year"]>, pct: number): { fleet: number; days_pct: number } | null =>
  y.sizes.filter((s) => s.days_pct >= pct).at(-1) ?? null;

/** Under other rules: the largest fleet that met the standard with each, and the runs it stands on. */
export function otherRules(d: CapacityDay): { arm: string; largest: number | null; failed: number | null }[] {
  const by = new Map<string, CapacityLevel[]>();
  for (const l of d.levels) if (l.arm) by.set(l.arm, [...(by.get(l.arm) ?? []), l]);
  return [...by].map(([arm, ls]) => {
    const failed = Math.min(...ls.filter((l) => !l.pass).map((l) => l.fleet)), ok = ls.filter((l) => l.pass && l.fleet < failed).map((l) => l.fleet);
    return { arm, largest: ok.length ? Math.max(...ok) : null, failed: Number.isFinite(failed) ? failed : null };
  });
}
