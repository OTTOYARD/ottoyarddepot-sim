// dayWords.test.ts: the page's numbers say no more than the lab measured, and its sentences stay short.
import { describe, expect, it } from "vitest";
import { publicText } from "@/lib/publicNames";
import type { DayFile, DayScore } from "@/lib/recordedDay";
import { BOARD_ORDER, DEPOT_STACK, GROUP, JOB, WHY_HEAD, clockCT, hourCT, howMade, insideAt, jobWords, minutes, percent, power, results, siteWords, soFar, whyHome, yardWords } from "./dayWords";

const wait = (n: number, mean: number | null, max: number | null) => ({ n, mean, p50: mean, p95: max, max, within_30_pct: 100 });
const SCORE = {
  charge_wait: wait(505, 2.4, 30), wash_wait: wait(202, 2.9, 10), bay_wait: wait(23, 5.4, 41.6),
  any_wait_within_30_pct: 99.96, over_30: 1, visits: 1506, rider_hours_met_pct: 99.7, most_resting_elsewhere: 414,
} as unknown as DayScore;

describe("the day's numbers", () => {
  it("takes the longest wait over every kind of job, not only the charge", () => {
    const r = Object.fromEntries(results(SCORE, 600).map((x) => [x.label, x]));
    expect(r["Longest wait for any job"].value).toBe("42 min");
    expect(r["Average wait for a charge"]).toMatchObject({ value: "2 min", of: "505 charges" });
    expect(r["Jobs that start within 30 min"]).toMatchObject({ value: "over 99.9%", of: "730 jobs" });
    expect(r["Visits to the depot"]).toMatchObject({ value: "1,506", of: "600 cars, 24 hours" });
  });

  it("says that a number is not there, and never shows a zero for it", () => {
    const none = results({ charge_wait: null, wash_wait: null, bay_wait: null } as unknown as DayScore, 600);
    expect(none.map((r) => r.value)).toEqual(Array(6).fill("not measured"));
  });

  it("says the day so far in the words of the day's results, and says when there is nothing yet", () => {
    expect(soFar({ jobs: 0, charges: 0, chargeWait: null, longest: null, over30: 0 })).toEqual([
      { value: "0", label: "charges started" }, { value: "none yet", label: "average wait for a charge" },
      { value: "none yet", label: "longest wait for any job" }, { value: "none yet", label: "of 0 jobs started within 30 min" },
    ]);
    expect(soFar({ jobs: 1, charges: 1, chargeWait: 0, longest: 0, over30: 0 }).map((t) => `${t.value} ${t.label}`)).toEqual([
      "1 charge started", "0 min average wait for a charge", "0 min longest wait for any job", "100% of 1 jobs started within 30 min",
    ]);
    // one job of 3,000 over the line never reads as 100%
    expect(soFar({ jobs: 3000, charges: 1, chargeWait: 1, longest: 31, over30: 1 })[3].value).toBe("over 99.9%");
  });

  it("names a job by its kind and its wait, and the power in MW", () => {
    expect(jobWords([0, 0, 12.2, 3])).toBe("A charge that waited 12 min");
    expect(jobWords([0, 1, 0, 3])).toBe("A wash that did not wait");
    expect(jobWords([0, 2, 0.4, 3])).toBe("Work in a service bay that waited under 1 min");
    expect(JOB.map((j) => j.color)).toEqual([GROUP.charging.color, GROUP.bay.color]);
    expect([power(0), power(1849), power(null), power(undefined)]).toEqual(["0.0 MW", "1.8 MW", "not measured", "not measured"]);
  });

  it("does not round a miss away", () => {
    expect(percent(100, 0)).toBe("100%");
    expect(percent(99.97, 1)).toBe("over 99.9%");
    expect(percent(99.94, 1)).toBe("99.9%");
    expect(minutes(0.4)).toBe("under 1 min");
    expect(minutes(0)).toBe("0 min");
    expect(minutes(null)).toBe("not measured");
  });

  it("keeps a label inside its chart: at the left edge it starts there, at the right edge it ends there", () => {
    expect(insideAt(0)).toEqual({ left: "0%", transform: "translateX(-0%)" });
    expect(insideAt(54)).toEqual({ left: "54%", transform: "translateX(-54%)" });
    expect(insideAt(100)).toEqual({ left: "100%", transform: "translateX(-100%)" });
  });

  it("tells the time in Central time, in summer and in winter", () => {
    expect(clockCT(Date.parse("2026-09-02T19:05:00Z"))).toBe("2:05 PM CT");
    expect(clockCT(Date.parse("2027-01-13T19:05:00Z"))).toBe("1:05 PM CT");
    expect(hourCT(Date.parse("2026-09-02T11:00:00Z"))).toBe("6 AM");
  });
});

describe("why the cars came home", () => {
  it("keeps a visit for a charge apart from a visit for other work", () => {
    const w = whyHome({
      low_soc_reserve: { visits: 105, battery_at_call: 9.6 }, critical_reserve: { visits: 4, battery_at_call: 6.7 }, ahead_of_rush: { visits: 236, battery_at_call: 14.4 },
      sensor_soil: { visits: 43, battery_at_call: 37.6 }, rider_flag_cleaning: { visits: 15, battery_at_call: 64.7 }, fault_major: { visits: 1, battery_at_call: null },
      fault_at_post: { visits: 12, battery_at_call: 69.4 },
    });
    expect(w.charge).toEqual([
      { label: "A rush comes, and the battery is low", visits: 236, battery: 14 },
      { label: "The battery is low", visits: 109, battery: 9 }, // two engine keys, one meaning, weighted by visits
    ]);
    expect(w.service).toEqual([
      { label: "A sensor is dirty", visits: 43, battery: 38 },
      { label: "A rider or the camera reports a dirty cabin", visits: 15, battery: 65 },
      { label: "A fault that needs no service bay", visits: 12, battery: 69 },
      { label: "A fault", visits: 1, battery: null },
    ]);
  });

  it("never counts a reason it does not know as a charge", () => {
    expect(whyHome({ a_new_trigger: { visits: 3, battery_at_call: 50 } })).toEqual({ charge: [], service: [{ label: "Another reason", visits: 3, battery: 50 }] });
    expect(whyHome(null)).toEqual({ charge: [], service: [] });
  });
});

describe("the page's sentences", () => {
  it("counts the depot from the recording's own layout", () => {
    const stalls = [...Array(30).fill({ type: "dcfc" }), ...Array(3).fill({ type: "wash_bay" }), { type: "service_bay" }];
    expect(siteWords({ stalls } as unknown as DayFile["layout"])).toBe("30 fast chargers, 3 wash bays and 1 service bay");
  });

  it("says how many cars the yard draws when it cannot draw them all", () => {
    expect(yardWords(121, 121)).toBe("121 cars at the depot");
    expect(yardWords(129, 126)).toBe("129 cars at the depot. The yard draws 126 of them");
    expect(yardWords(1, 1)).toBe("1 car at the depot");
  });

  const layout = { stalls: [{ type: "dcfc" }] } as unknown as DayFile["layout"];
  const RULES = { charge_target_pct: 100, charge_target_lowest_pct: 100, look_ahead_h: 24, ahead_max_pct: 35, battery_cooled_while_charging: true };
  const made = (s: object) => howMade({ layout, score: s as DayScore });
  const NEW = { rules: { ...RULES, sensor_early: 0.25 }, met_of_all_riders_pct: 88.5, left_with_one_or_two_small_codes_open: 253, departures: 526, most_resting_elsewhere_day: 20, most_parked_in_the_city_day: 31 };

  it("says the rules of the day that the file carries, and no others", () => {
    const all = made({ rules: RULES, most_resting_elsewhere_day: 214, longest_out_h: 35.1, left_short: 0, left_with_work_open: 0 });
    expect(all).toContain("The charge target is 100% battery.");
    expect(all).toContain("OTTO-Q can call a car early, at 35% battery or less, if the chargers will be full later.");
    expect(all).toContain("In the day, up to 214 cars rest away from the depot.");
    expect(all).toContain("No car left before its charge and its booked work were done.");
    // no look ahead in the rules, and a car that left with work open: neither sentence stands
    const other = made({ rules: { ...RULES, look_ahead_h: 0, charge_target_lowest_pct: 80 }, left_short: 0, left_with_work_open: 1 });
    expect(other.some((s) => /early|No car left/.test(s))).toBe(false);
    expect(other).toContain("The charge target is 80% to 100% battery.");
    expect(made({})).toHaveLength(5);
    expect(made({})).toContain("A wait starts when the car is at the depot and is free for the job. The drive home comes before that.");
  });

  it("says what the riders' figure leaves out, which cars may come early for a clean, and which small faults stay open", () => {
    const all = made(NEW);
    expect(all).toContain("Before a rush, OTTO-Q can also call a car for an early sensor clean.");
    expect(all).toContain("At some hours riders ask for more than 90% of the fleet. Of all their car-hours, they get 88.5%.");
    expect(all).toContain("In 253 of 526 departures the car had 1 or 2 small trouble codes. A third code calls it to a service bay.");
    // the cars counted by their own speed stand before the older count
    expect(all).toContain("In the day, up to 31 cars rest away from the depot.");
    expect(results({ ...SCORE, most_resting_elsewhere_night: 256, most_parked_in_the_city_night: 270 }, 475).at(-1)).toMatchObject({ value: "270" });
    // a day under the older rule calls no car early for a clean
    expect(made({ ...NEW, rules: { ...RULES, sensor_early: 0 } }).some((s) => /sensor clean/.test(s))).toBe(false);
  });

  it("says the rules on faults and dirty cars, and what the day's own faults did, on a day that ran under them", () => {
    const FAULTS = { came_up: 22, called: { n: 22, mean: 1, p50: 1, p95: 1, max: 1, within_30_pct: 100 }, not_called: 0 };
    const all = made({ rules: { ...RULES, rules: 11 }, faults: FAULTS, left_with_a_fault_open: 0 });
    expect(all).toContain("A car with a fault comes home at once. It works again when the fault is gone.");
    expect(all).toContain("On this day 22 faults came up. The slowest call home came after 1 min.");
    expect(all).toContain("No car left the depot with an open fault.");
    expect(all).toContain("A scheduled wash waits for the next visit. A report of a dirty cabin calls the car home at once.");
    // a car that left with a fault, or a day under the older rules: the sentence does not stand
    expect(made({ rules: { ...RULES, rules: 11 }, faults: FAULTS, left_with_a_fault_open: 1 })).not.toContain("No car left the depot with an open fault.");
    expect(made({ ...NEW, faults: FAULTS, left_with_a_fault_open: 0 }).some((s) => /fault|dirty/.test(s))).toBe(false);
    for (const s of all) for (const one of s.split(/(?<=\.)\s/)) expect(one.split(/\s+/).length, one).toBeLessThanOrEqual(20);
  });

  it("says it when a day runs without the planner, and never on another day", () => {
    const line = "On this day OTTO-Q does not plan the chargers. Each car comes home near 10% battery, at any hour.";
    const without = made({ ...NEW, rules: { ...RULES, look_ahead_h: 0, ahead_max_pct: 20, sensor_early: 0, whatif_no_planning: 1 } });
    expect(without).toContain(line);
    expect(without.some((s) => /early/.test(s))).toBe(false);
    expect(made(NEW)).not.toContain(line);
  });

  it("says the battery at which a car comes home for a charge, on a day that ran under that rule", () => {
    const at15 = { ...RULES, rules: 12, ahead_max_pct: 20, return_by_pct: 15 };
    const all = made({ rules: at15 });
    expect(all).toContain("At 15% battery, OTTO-Q calls a car home for a charge at once.");
    expect(all).toContain("OTTO-Q can call a car early, at 20% battery or less, if the chargers will be full later.");
    expect(made({ rules: { ...at15, look_ahead_h: 0, whatif_no_planning: 1 } })).toContain("On this day OTTO-Q does not plan the chargers. Each car comes home at 15% battery, at any hour.");
    // an older day, whose cars worked on to about 10%
    for (const rules of [RULES, { ...RULES, return_by_pct: 0 }]) expect(made({ rules }).some((s) => /for a charge at once/.test(s))).toBe(false);
    for (const s of all) for (const one of s.split(/(?<=\.)\s/)) expect(one.split(/\s+/).length, one).toBeLessThanOrEqual(20);
  });

  it("holds a sentence to 20 words, and names no product", () => {
    const said = [...BOARD_ORDER.flatMap((g) => [GROUP[g].label, GROUP[g].hint]), ...Object.values(WHY_HEAD), yardWords(129, 126),
      ...made({ rules: RULES, most_resting_elsewhere_day: 214, longest_out_h: 35.1, left_short: 0, left_with_work_open: 0 }), ...made(NEW),
      ...made({ rules: { ...RULES, look_ahead_h: 0, whatif_no_planning: 1 } })];
    for (const s of said) {
      for (const one of s.split(/(?<=\.)\s/)) expect(one.split(/\s+/).length, one).toBeLessThanOrEqual(20);
      expect(publicText(s)).toBe(s);
    }
  });

  it("gives each group its own colour, and stacks the groups of the depot only", () => {
    expect(new Set(BOARD_ORDER.map((g) => GROUP[g].color)).size).toBe(BOARD_ORDER.length);
    expect([...DEPOT_STACK].sort()).toEqual(BOARD_ORDER.filter((g) => g !== "home" && g !== "out").sort());
  });
});
