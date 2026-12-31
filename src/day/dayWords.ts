// The words, colours and number forms of the recorded-day page. Pure, so every one is tested.
//
// The four colours of a car at the depot pass the colour-blind and contrast checks as neighbours in this order, on this
// page's background: waits, on a fast charger, in a bay, ready. A car away from the depot is grey: it is context.
import type { CarGroup, DayFile, DayScore, DayWaits, JobRow, SoFar } from "@/lib/recordedDay";

export const GROUP: Record<CarGroup, { label: string; hint: string; color: string }> = {
  charging: { label: "On a fast charger", hint: "The arm connects the car. A clean arm works in the cabin during the charge.", color: "#338ced" },
  waiting: { label: "Waits", hint: "The car is at the depot. Its next job has not started.", color: "#e76624" },
  bay: { label: "In a wash or service bay", hint: "A machine washes the car, or a person repairs it.", color: "#e24d8b" },
  ready: { label: "Ready", hint: "All work on the car is done. It leaves when a rider needs it.", color: "#0aac23" },
  home: { label: "On the way home", hint: "OTTO-Q called the car. It drives to the depot.", color: "#aab4c4" },
  out: { label: "Out on the road", hint: "The car serves riders, or rests near them.", color: "#667085" },
};
/** A group's cars in a sentence of numbers: "5 wait". */
export const SAYS: Record<CarGroup, string> = {
  charging: "on a fast charger", waiting: "wait", bay: "in a wash or service bay", ready: "ready", home: "on the way home", out: "out on the road",
};
/** The board's order: the depot first, then the road. */
export const BOARD_ORDER: readonly CarGroup[] = ["charging", "waiting", "bay", "ready", "home", "out"];
/** The strip's stack, from the baseline up. Neighbours pass the colour checks in this order. */
export const DEPOT_STACK: readonly CarGroup[] = ["waiting", "charging", "bay", "ready"];

/** Where a label stands over a chart, at a percent of its width: it moves left with the pointer, so it never leaves the chart, on a phone too. */
export const insideAt = (percent: number) => ({ left: `${percent}%`, transform: `translateX(-${percent}%)` });

export const cars = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "car" : "cars"}`;

/** The sim clock in Central time: "2:05 PM CT". */
export const clockCT = (ms: number) =>
  `${new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" })} CT`;
/** A tick mark on the time axis: "6 AM". */
export const hourCT = (ms: number) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", timeZone: "America/Chicago" });

const NONE = "not measured";
export const minutes = (x: number | null | undefined) =>
  typeof x !== "number" || !Number.isFinite(x) ? NONE : x > 0 && x < 1 ? "under 1 min" : `${Math.round(x)} min`;
/** Never rounds a miss away: 99.96% is "over 99.9%", not "100%". */
export function percent(x: number | null | undefined, misses?: number | null): string {
  if (typeof x !== "number" || !Number.isFinite(x)) return NONE;
  if (x >= 99.95 && (misses ?? 0) > 0) return "over 99.9%";
  return `${Number(x.toFixed(1))}%`;
}
export const count = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) ? x.toLocaleString("en-US") : NONE);

const jobs = (w: DayWaits | null | undefined) => w?.n ?? 0;

/** The day's results, as the lab scored them: a label, a value, and what the value counts. */
export function results(s: DayScore, fleet: number): { label: string; value: string; of: string }[] {
  const n = jobs(s.charge_wait) + jobs(s.wash_wait) + jobs(s.bay_wait);
  const longest = Math.max(...[s.charge_wait?.max, s.wash_wait?.max, s.bay_wait?.max].map((x) => (typeof x === "number" ? x : -1)));
  return [
    { label: "Average wait for a charge", value: minutes(s.charge_wait?.mean), of: `${count(s.charge_wait?.n)} charges` },
    { label: "Longest wait for any job", value: minutes(longest < 0 ? null : longest), of: "a charge, a wash or a repair" },
    { label: "Jobs that start within 30 min", value: percent(s.any_wait_within_30_pct, s.over_30), of: `${count(n)} jobs` },
    { label: "Visits to the depot", value: count(s.visits), of: `${cars(fleet)}, 24 hours` },
    { label: "Rider hours met", value: percent(s.rider_hours_met_pct), of: "car-hours that riders ask for, up to 90% of the fleet" },
    { label: "Cars that rest off site at night", value: count(s.most_parked_in_the_city_night ?? s.most_resting_elsewhere_night ?? s.most_resting_elsewhere), of: "the most at one time" },
  ];
}

// ── the day up to the clock ─────────────────────────────────────────────────
/** The dots of the wait chart: a charge, or a job in a bay. Two colours that stay apart for every kind of colour vision. */
export const JOB: readonly { label: string; color: string }[] = [
  { label: "Charge", color: GROUP.charging.color },
  { label: "Wash or service bay", color: GROUP.bay.color },
];
const JOB_SAYS = ["A charge", "A wash", "Work in a service bay"];
/** "A wash that waited 12 min". */
export const jobWords = ([, kind, min]: JobRow) => `${JOB_SAYS[kind] ?? "A job"} that ${min > 0 ? `waited ${minutes(min)}` : "did not wait"}`;
/** "2.3 MW", from the chargers' own meters. */
export const power = (kw: number | null | undefined) => (typeof kw === "number" && Number.isFinite(kw) ? `${(kw / 1000).toFixed(1)} MW` : NONE);

/** The day's results as far as the clock has come: the same counts as `results`, so at the end of the day they say the same. */
export function soFar(s: SoFar): { label: string; value: string }[] {
  const none = "none yet";
  return [
    { value: count(s.charges), label: s.charges === 1 ? "charge started" : "charges started" },
    { value: s.chargeWait === null ? none : minutes(s.chargeWait), label: "average wait for a charge" },
    { value: s.longest === null ? none : minutes(s.longest), label: "longest wait for any job" },
    { value: s.jobs ? percent((100 * (s.jobs - s.over30)) / s.jobs, s.over30) : none, label: `of ${count(s.jobs)} jobs started within 30 min` },
  ];
}

// ── why a car comes home ─────────────────────────────────────────────────────
// Chase, 2026-12-28: "make sure you differentiate between returning for the sole purpose of a charge ... versus charging
// being secondary to another service". So the visits stand in two lists, and a reason this table does not know is named
// as such: it never counts as a charge.
type Main = "charge" | "service";
const WHY: Record<string, { main: Main; label: string }> = {
  low_soc_reserve: { main: "charge", label: "The battery is low" },
  critical_reserve: { main: "charge", label: "The battery is low" },
  ahead_of_rush: { main: "charge", label: "A rush comes, and the battery is low" },
  surplus_to_demand: { main: "charge", label: "No rider needs the car at night" },
  sensor_soil: { main: "service", label: "A sensor is dirty" },
  sensor_clean_ahead: { main: "service", label: "A rush comes, and a sensor is almost dirty" },
  rider_flag_cleaning: { main: "service", label: "A rider or the camera reports a dirty cabin" },
  daily_check_in: { main: "service", label: "The daily check is due" },
  timer_backstop: { main: "service", label: "The car was away too long" },
  wash_cadence: { main: "service", label: "A wash is due" },
  service_interval_due: { main: "service", label: "Planned service is due" },
  fault_major: { main: "service", label: "A fault" },
  fault_safety_critical: { main: "service", label: "A fault" },
  fault_at_post: { main: "service", label: "A fault that needs no service bay" },
  comms_stale: { main: "service", label: "The car sends no signal" },
};
export const WHY_HEAD: Record<Main, string> = {
  charge: "The charge is the main reason",
  service: "Other work is the main reason. The car also charges.",
};
export interface WhyRow { label: string; visits: number; battery: number | null }

/** The visits of the day by main reason, most first. Two engine keys with one meaning are one row. */
export function whyHome(why: DayScore["why"]): Record<Main, WhyRow[]> {
  const out: Record<Main, Map<string, { visits: number; sum: number; read: number }>> = { charge: new Map(), service: new Map() };
  for (const [key, v] of Object.entries(why ?? {})) {
    if (!v?.visits) continue;
    const { main, label } = WHY[key] ?? { main: "service" as Main, label: "Another reason" };
    const r = out[main].get(label) ?? { visits: 0, sum: 0, read: 0 };
    r.visits += v.visits;
    if (typeof v.battery_at_call === "number") { r.sum += v.battery_at_call * v.visits; r.read += v.visits; }
    out[main].set(label, r);
  }
  const rows = (m: Map<string, { visits: number; sum: number; read: number }>) =>
    [...m].map(([label, r]) => ({ label, visits: r.visits, battery: r.read ? Math.round(r.sum / r.read) : null })).sort((a, b) => b.visits - a.visits);
  return { charge: rows(out.charge), service: rows(out.service) };
}

/** What stands at the depot of the recording, counted from its own layout: "30 fast chargers, 3 wash bays and 2 service bays". */
export function siteWords(layout: DayFile["layout"]): string {
  const n = (type: string) => layout.stalls.filter((s) => s.type === type).length;
  const some = (k: number, one: string) => `${k} ${one}${k === 1 ? "" : "s"}`;
  return `${some(n("dcfc"), "fast charger")}, ${some(n("wash_bay"), "wash bay")} and ${some(n("service_bay"), "service bay")}`;
}

/** The rules of the lab day, one sentence each, from the file. A rule the file does not carry is not said. */
export function howMade({ layout, score }: Pick<DayFile, "layout" | "score">): string[] {
  const out = [
    "The lab ran the twin's engine on a private copy of the depot.",
    `The depot has ${siteWords(layout)}.`,
    "The lab engine has rules that the live engine does not have yet.",
    "A wait starts when the car is at the depot and is free for the job. The drive home comes before that.",
  ];
  const r = score.rules;
  if (typeof r?.charge_target_pct === "number") {
    const low = r.charge_target_lowest_pct ?? r.charge_target_pct;
    out.push(low < r.charge_target_pct ? `The charge target is ${percent(low)} to ${percent(r.charge_target_pct)} battery.` : `The charge target is ${percent(low)} battery.`);
  }
  const by = r?.return_by_pct ?? 0, plans = (r?.look_ahead_h ?? 0) > 0 && typeof r?.ahead_max_pct === "number";
  // Chase, 2026-12-31: a car that only needs a charge comes home between 15 and 20% battery
  if (by > 0) out.push(`At ${percent(by)} battery, OTTO-Q calls a car home for a charge at once.`);
  if (plans) out.push(`OTTO-Q can call a car early, at ${percent(r!.ahead_max_pct!)} battery or less, if the chargers will be full later.`);
  if ((r?.look_ahead_h ?? 0) > 0 && (r?.sensor_early ?? 0) > 0) out.push("Before a rush, OTTO-Q can also call a car for an early sensor clean.");
  if ((r?.whatif_no_planning ?? 0) > 0) out.push(`On this day OTTO-Q does not plan the chargers. Each car comes home ${by > 0 ? `at ${percent(by)}` : "near 10%"} battery, at any hour.`);
  if (r?.battery_cooled_while_charging) out.push("The lab assumes that a car cools its battery while it charges.");
  if (typeof score.met_of_all_riders_pct === "number") out.push(`At some hours riders ask for more than 90% of the fleet. Of all their car-hours, they get ${percent(score.met_of_all_riders_pct)}.`);
  const parked = score.most_parked_in_the_city_day ?? score.most_resting_elsewhere_day;
  if (parked) out.push(`In the day, up to ${cars(parked)} rest away from the depot.`);
  if (typeof score.longest_out_h === "number") out.push(`The longest time a car stayed away from the depot is ${Math.round(score.longest_out_h)} hours.`);
  if (score.left_short === 0 && score.left_with_work_open === 0) out.push("No car left before its charge and its booked work were done.");
  // Chase, 2026-12-30: no car works with an open fault, a scheduled wash waits for the next visit, and a car known to be dirty comes home
  if ((r?.rules ?? 0) >= 11) {
    out.push("A car with a fault comes home at once. It works again when the fault is gone.");
    if (score.faults?.came_up && typeof score.faults.called?.max === "number") {
      out.push(`On this day ${count(score.faults.came_up)} faults came up. The slowest call home came after ${minutes(score.faults.called.max)}.`);
    }
    if (score.left_with_a_fault_open === 0) out.push("No car left the depot with an open fault.");
    out.push("A scheduled wash waits for the next visit. A report of a dirty cabin calls the car home at once.");
  }
  if (score.left_with_one_or_two_small_codes_open && score.departures) out.push(`In ${count(score.left_with_one_or_two_small_codes_open)} of ${count(score.departures)} departures the car had 1 or 2 small trouble codes. A third code calls it to a service bay.`);
  out.push("This page shows one simulated day. Other days give other results.");
  return out;
}

/** The cars at the depot, and how many of them the yard draws when it cannot draw all. */
export const yardWords = (onSite: number, drawn: number) =>
  `${cars(onSite)} at the depot${drawn < onSite ? `. The yard draws ${drawn.toLocaleString("en-US")} of them` : ""}`;
