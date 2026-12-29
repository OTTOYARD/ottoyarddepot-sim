// ============================================================================
// capacity — the words and numbers of the Capacity tab: how many cars the depot can take in a day before the wait for
// a post breaks, measured in the research lab (otto-q-core lab/research/p4_max_throughput: capacity_curve.json).
//
// RESEARCH, NOT LIVE. Every number here is a lab day: a private copy of the production engine, run unpaced at fleet
// sizes the live twin does not hold. Nothing in the engine reads it. The tab says so in its banner; this file only
// shapes what the tab draws, and draws nothing the lab did not measure (a missing value is MISSING, never a 0).
//
// Two sources, in this order:
//   1. the research feed (otto-q-core 0793, public.ottoq_research_feed): the finding whose slug is CAPACITY_SLUG carries
//      the curve as metrics.curve;
//   2. the reading bundled with the app (src/data/capacityCurve.json), a committed copy of the lab's file, empty until
//      a checked curve exists.
// The tab says which one it drew and when it was read.
// ============================================================================
import type { ResearchFeed } from "@/lib/ottoTwin";
import { MISSING } from "@/lib/research";

export const CAPACITY_SLUG = "p4-capacity-curve";

export type CapacityBand = "comfortable" | "strained" | "broken";
/** [low, high] across the seeds of one fleet size. */
export type Range = [number, number];

export interface CapacityHour {
  hour: number;
  at_gate: number | null;
  plugged_in: number | null;
  left_ready: number | null;
  wait_p50: number | null;
  wait_p95: number | null;
  within_contract: number | null;
  charged: number | null;
}

export interface CapacityShape {
  seed: number | null;
  /** UTC instant the lab day starts at (6 AM Central). */
  sim_start: string;
  /** Every half hour from the start, both ends included. */
  line_for_a_post: number[];
  cars_inside: number[];
  charging_at_once: number[];
  by_hour: CapacityHour[];
}

export interface CapacityLevel {
  fleet: number;
  tag: string;
  seeds: (number | null)[];
  run_ids: string[];
  band: CapacityBand;
  visits_a_day: Range | null;
  left_ready_a_day: Range | null;
  visits_per_car_per_day: Range | null;
  steady_visits_per_hour: Range | null;
  within_contract_wait_pct: Range | null;
  within_contract_wait_pct_mean: number | null;
  within_contract_wait_pct_whole_day: Range | null;
  wait_from_gate_min: Partial<Record<"mean" | "p50" | "p90" | "p95" | "p99" | "max", Range | null>>;
  wait_p50_mean: number | null;
  wait_p95_mean: number | null;
  gate_to_leaving_min: Partial<Record<"p50" | "p90" | "p95", Range | null>>;
  best_30_min: Partial<Record<"left_ready" | "plugged_in" | "through_the_gate", Range | null>>;
  best_60_min: Partial<Record<"left_ready" | "plugged_in", Range | null>>;
  posts_charging_share_pct: Range | null;
  most_charging_at_once: Range | null;
  line_for_a_post: { max: Range | null; mean: Range | null };
  /** Of the site's posts, the mean count in each state over the 5-minute ticks when 5 or more cars waited; null when none did. */
  posts_while_waiting: PostStates | null;
  still_waiting_for_a_post_at_end: Range | null;
  left_below_target: number;
  left_with_needed_service_open: number;
  shape: CapacityShape | null;
}

/** What the posts were doing. The five counts add to the site's posts. */
export interface PostStates {
  charging: number;
  held_not_charging: number;
  reserved_empty: number;
  free_after_fault: number;
  free: number;
}
export const POST_STATE_LABEL: Readonly<Record<keyof PostStates, string>> = {
  charging: "Charging",
  held_not_charging: "Car on the post, not charging",
  reserved_empty: "Held for a car on its way",
  free_after_fault: "Out after a fault",
  free: "Free",
};
export const POST_STATE_ORDER: readonly (keyof PostStates)[] = ["charging", "held_not_charging", "reserved_empty", "free_after_fault", "free"];

export interface CapacityVerdict {
  largest_comfortable_fleet: number | null;
  visits_a_day_at_largest_comfortable_fleet: Range | null;
  first_fleet_not_comfortable: number | null;
  first_broken_fleet: number | null;
  most_visits_in_any_day: number | null;
  saturated: {
    busiest_clock_hour_after_start_up: number | null;
    busiest_steady_window_mean_per_hour: number | null;
    times_24_busiest_hour: number | null;
    times_24_steady_mean: number | null;
  };
}

export interface CapacitySite {
  site: string;
  levels: CapacityLevel[];
  verdict: CapacityVerdict;
}

export interface CapacityCurve {
  read_at: string;
  engine_ledger_newest: string | null;
  day: string;
  contract_wait_min: number;
  days: number;
  sites: CapacitySite[];
}

// ── reading ──────────────────────────────────────────────────────────────────
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const range = (v: unknown): Range | null => {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const a = num(v[0]);
  const b = num(v[1]);
  return a === null || b === null ? null : [a, b];
};
const nums = (v: unknown): number[] => (Array.isArray(v) ? v.map((x) => num(x) ?? 0) : []);
const ranges = <K extends string>(v: unknown, keys: readonly K[]): Partial<Record<K, Range | null>> => {
  const o = isObj(v) ? v : {};
  const out: Partial<Record<K, Range | null>> = {};
  for (const k of keys) out[k] = range(o[k]);
  return out;
};
const BANDS: readonly CapacityBand[] = ["comfortable", "strained", "broken"];

function readShape(v: unknown): CapacityShape | null {
  if (!isObj(v)) return null;
  const start = str(v.sim_start);
  if (!start || Number.isNaN(Date.parse(start))) return null;
  return {
    seed: num(v.seed),
    sim_start: start,
    line_for_a_post: nums(v.line_for_a_post),
    cars_inside: nums(v.cars_inside),
    charging_at_once: nums(v.charging_at_once),
    by_hour: (Array.isArray(v.by_hour) ? v.by_hour : []).filter(isObj).map((h) => ({
      hour: num(h.hour) ?? 0,
      at_gate: num(h.at_gate),
      plugged_in: num(h.plugged_in),
      left_ready: num(h.left_ready),
      wait_p50: num(h.wait_p50),
      wait_p95: num(h.wait_p95),
      within_contract: num(h.within_contract),
      charged: num(h.charged),
    })),
  };
}

function readPostStates(v: unknown): PostStates | null {
  if (!isObj(v)) return null;
  const charging = num(v.charging);
  if (charging === null) return null;
  return {
    charging,
    held_not_charging: num(v.held_not_charging) ?? 0,
    reserved_empty: num(v.reserved_empty) ?? 0,
    free_after_fault: num(v.free_after_fault) ?? 0,
    free: num(v.free) ?? 0,
  };
}

function readLevel(v: unknown): CapacityLevel | null {
  if (!isObj(v)) return null;
  const fleet = num(v.fleet);
  const band = BANDS.find((b) => b === v.band);
  if (fleet === null || !band) return null;
  const line = isObj(v.line_for_a_post) ? v.line_for_a_post : {};
  return {
    fleet,
    tag: str(v.tag) ?? "",
    seeds: Array.isArray(v.seeds) ? v.seeds.map(num) : [],
    run_ids: Array.isArray(v.run_ids) ? v.run_ids.filter((x): x is string => typeof x === "string") : [],
    band,
    visits_a_day: range(v.visits_a_day),
    left_ready_a_day: range(v.left_ready_a_day),
    visits_per_car_per_day: range(v.visits_per_car_per_day),
    steady_visits_per_hour: range(v.steady_visits_per_hour),
    within_contract_wait_pct: range(v.within_contract_wait_pct),
    within_contract_wait_pct_mean: num(v.within_contract_wait_pct_mean),
    within_contract_wait_pct_whole_day: range(v.within_contract_wait_pct_whole_day),
    wait_from_gate_min: ranges(v.wait_from_gate_min, ["mean", "p50", "p90", "p95", "p99", "max"] as const),
    wait_p50_mean: num(v.wait_p50_mean),
    wait_p95_mean: num(v.wait_p95_mean),
    gate_to_leaving_min: ranges(v.gate_to_leaving_min, ["p50", "p90", "p95"] as const),
    best_30_min: ranges(v.best_30_min, ["left_ready", "plugged_in", "through_the_gate"] as const),
    best_60_min: ranges(v.best_60_min, ["left_ready", "plugged_in"] as const),
    posts_charging_share_pct: range(v.posts_charging_share_pct),
    most_charging_at_once: range(v.most_charging_at_once),
    line_for_a_post: { max: range(line.max), mean: range(line.mean) },
    posts_while_waiting: readPostStates(v.posts_while_5_or_more_waited),
    still_waiting_for_a_post_at_end: range(v.still_waiting_for_a_post_at_end),
    left_below_target: num(v.left_below_target) ?? 0,
    left_with_needed_service_open: num(v.left_with_needed_service_open) ?? 0,
    shape: readShape(v.shape),
  };
}

function readSite(v: unknown): CapacitySite | null {
  if (!isObj(v)) return null;
  const site = str(v.site);
  const levels = (Array.isArray(v.levels) ? v.levels : []).map(readLevel).filter((l): l is CapacityLevel => l !== null);
  if (!site || levels.length === 0) return null;
  const vd = isObj(v.verdict) ? v.verdict : {};
  const sat = isObj(vd.saturated) ? vd.saturated : {};
  return {
    site,
    levels,
    verdict: {
      largest_comfortable_fleet: num(vd.largest_comfortable_fleet),
      visits_a_day_at_largest_comfortable_fleet: range(vd.visits_a_day_at_largest_comfortable_fleet),
      first_fleet_not_comfortable: num(vd.first_fleet_not_comfortable),
      first_broken_fleet: num(vd.first_broken_fleet),
      most_visits_in_any_day: num(vd.most_visits_in_any_day),
      saturated: {
        busiest_clock_hour_after_start_up: num(sat.busiest_clock_hour_after_start_up),
        busiest_steady_window_mean_per_hour: num(sat.busiest_steady_window_mean_per_hour),
        times_24_busiest_hour: num(sat.times_24_busiest_hour),
        times_24_steady_mean: num(sat.times_24_steady_mean),
      },
    },
  };
}

/** The lab's curve from whatever JSON carried it, or null when it holds no site with a fleet size to draw. Never throws. */
export function readCapacityCurve(v: unknown): CapacityCurve | null {
  if (!isObj(v)) return null;
  const sites = (Array.isArray(v.sites) ? v.sites : []).map(readSite).filter((s): s is CapacitySite => s !== null);
  const readAt = str(v.read_at);
  if (sites.length === 0 || !readAt) return null;
  return {
    read_at: readAt,
    engine_ledger_newest: str(v.engine_ledger_newest),
    day: str(v.day) ?? "",
    contract_wait_min: num(v.contract_wait_min) ?? 30,
    days: num(v.days) ?? 0,
    sites,
  };
}

/** The curve the research feed carries (the CAPACITY_SLUG finding's metrics.curve), or null. */
export function curveFromFeed(feed: ResearchFeed | null | undefined): CapacityCurve | null {
  const f = feed?.findings.find((x) => x.slug === CAPACITY_SLUG);
  return f ? readCapacityCurve((f.metrics as Record<string, unknown>).curve) : null;
}

// ── words ────────────────────────────────────────────────────────────────────
export const BAND_LABEL: Readonly<Record<CapacityBand, string>> = {
  comfortable: "Comfortable",
  strained: "Strained",
  broken: "Broken",
};

const n1 = (x: number): string => (Number.isInteger(x) ? x.toLocaleString("en-US") : x.toLocaleString("en-US", { maximumFractionDigits: 1 }));

/** "418", "640–655", or MISSING. `unit` follows the number(s) with no space ("%") or as given (" min"). */
export function rangeText(r: Range | null | undefined, unit = ""): string {
  if (!r) return MISSING;
  const [a, b] = r;
  return a === b ? `${n1(a)}${unit}` : `${n1(a)}–${n1(b)}${unit}`;
}

export const numText = (x: number | null | undefined, unit = ""): string => (x === null || x === undefined ? MISSING : `${n1(x)}${unit}`);

/** The middle of a range, for a chart point. */
export const mid = (r: Range | null | undefined): number | null => (r ? (r[0] + r[1]) / 2 : null);

const CT_HOUR = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hour12: true });
const CT_HOUR_MIN = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit", hour12: true });

/** The Central clock time `minutes` after the lab day's start: "6 AM", "2:30 PM". */
export function ctClock(simStart: string, minutes: number): string {
  const ms = Date.parse(simStart) + minutes * 60_000;
  if (Number.isNaN(ms)) return MISSING;
  return (minutes % 60 === 0 ? CT_HOUR : CT_HOUR_MIN).format(ms).replace(/\s+/g, " ");
}

/** A fleet size's label: "200 cars", or "200 cars (tag)" for a what-if. */
export const levelLabel = (l: Pick<CapacityLevel, "fleet" | "tag">): string => `${l.fleet} cars${l.tag ? ` (${l.tag})` : ""}`;

/** The site's fleet sizes as built (no what-if tag), smallest first. */
export const baseLevels = (s: CapacitySite): CapacityLevel[] =>
  s.levels.filter((l) => !l.tag).sort((a, b) => a.fleet - b.fleet);

/** One chart row per fleet size. */
export interface CurvePoint {
  fleet: number;
  band: CapacityBand;
  within: number | null;
  withinLow: number | null;
  withinHigh: number | null;
  waitP50: number | null;
  waitP95: number | null;
  visits: number | null;
  perHour: number | null;
}
export function curvePoints(s: CapacitySite): CurvePoint[] {
  return baseLevels(s).map((l) => ({
    fleet: l.fleet,
    band: l.band,
    within: l.within_contract_wait_pct_mean ?? mid(l.within_contract_wait_pct),
    withinLow: l.within_contract_wait_pct?.[0] ?? null,
    withinHigh: l.within_contract_wait_pct?.[1] ?? null,
    waitP50: l.wait_p50_mean ?? mid(l.wait_from_gate_min.p50),
    waitP95: l.wait_p95_mean ?? mid(l.wait_from_gate_min.p95),
    visits: mid(l.visits_a_day),
    perHour: mid(l.steady_visits_per_hour),
  }));
}

/** One chart row per half hour of a fleet size's day. */
export interface ShapePoint {
  at: string;
  line: number;
  charging: number;
  inside: number;
}
export function shapePoints(shape: CapacityShape | null): ShapePoint[] {
  if (!shape) return [];
  return shape.line_for_a_post.map((line, i) => ({
    at: ctClock(shape.sim_start, i * 30),
    line,
    charging: shape.charging_at_once[i] ?? 0,
    inside: shape.cars_inside[i] ?? 0,
  }));
}
