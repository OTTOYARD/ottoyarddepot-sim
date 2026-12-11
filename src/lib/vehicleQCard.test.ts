import { describe, it, expect } from "vitest";
import run from "@/components/tabs/__fixtures__/ottoqRun.1ccad49b.json";
import live from "@/engine/__fixtures__/twinRun.live0922rec.json";
import type { ActivityFeedRow } from "@/store/activityFeedStore";
import type { TwinSnapshot, TwinVisitCard } from "@/lib/ottoTwin";
import {
  DASH, buildQCard, clock, currentVisitRows, holdWhy, needState, releaseWords, stallCodeMap, stepLabel, waitsForWords,
  type QDepotCard,
} from "@/lib/vehicleQCard";

// ── fixtures ────────────────────────────────────────────────────────────────
// (1) REAL: ottoqRun.1ccad49b.json — 116 depot cards of a finished busy_day run (state, stall, target; soc and the
//     card body were not capturable for a finished run and are null). The card must stay honest on exactly that.
// (2) CONTRACT: no live ottoq_depot_cards capture with a populated `card` exists in this repo, so DC_CHARGING is built
//     key-for-key from the SQL that writes it (otto-q-core 0460: steps/needs/reservations; 0506: atom, overdue_min;
//     0507/0509: expected_end, eta_source, over_plan_min; 0512: performed_by, awaiting_triage). The VALUES are
//     illustrative; the KEYS and their meanings are the contract's.
// (3) REAL: twinRun.live0922rec.json — a recording of the public snapshot endpoint (states, stalls, reservations).

const VID = "c7d24f18-164f-46f1-88aa-6f747c6668fc";
const CLOCK = "2026-09-22T15:10:00+00:00";

const DC_CHARGING: QDepotCard = {
  vehicle_id: VID,
  display_name: "Waymo-AV-014",
  state: "in_wash_bay",
  soc: 100,
  target_soc: 100,
  stall: { id: "wash-2-id", code: "NASH-WASH-02", kind: "wash" },
  reservations: [
    { booking_id: "b1", purpose: "wash", state: "active", stall_code: "NASH-WASH-02", stall_kind: "wash",
      starts_at: "2026-09-22T15:00:00+00:00", ends_at: "2026-09-22T15:20:00+00:00", need_atom: "exterior_wash", booked_by: "otto_q" },
    { booking_id: "b2", purpose: "inspect", state: "held", stall_code: "NASH-SVC-03", stall_kind: "service_bay",
      starts_at: "2026-09-22T15:25:00+00:00", ends_at: "2026-09-22T15:31:00+00:00", need_atom: "readiness_check", booked_by: "otto_q" },
    { booking_id: "b3", purpose: "staging", state: "held", stall_code: "NASH-STG-12", stall_kind: "staging",
      starts_at: "2026-09-22T15:33:00+00:00", ends_at: "2026-09-22T16:30:00+00:00", need_atom: null, booked_by: "otto_q" },
  ],
  card: {
    urgency: "standard",
    dispatch_due_at: "2026-09-22T16:30:00+00:00",
    needs: [
      { svc: "charge", status: "done", done_at: "2026-09-22T14:52:00+00:00", must_do: true },
      { svc: "interior_inspection", status: "done", done_at: "2026-09-22T14:40:00+00:00", must_do: true, performed_by: "charger_sensors" },
      { svc: "exterior_wash", status: "in_progress", must_do: true },
      { svc: "readiness_check", status: "pending", must_do: true },
    ],
    steps: [
      { seq: 1, leg_type: "taxi", status: "done", planned_start: "2026-09-22T13:58:00+00:00", planned_end: "2026-09-22T14:01:00+00:00",
        actual_start: "2026-09-22T13:58:00+00:00", actual_end: "2026-09-22T14:01:30+00:00" },
      { seq: 2, leg_type: "charge_dcfc", atom: null, status: "done", planned_start: "2026-09-22T14:01:00+00:00", planned_end: "2026-09-22T14:45:00+00:00",
        actual_start: "2026-09-22T14:02:00+00:00", actual_end: "2026-09-22T14:52:00+00:00" },
      { seq: 3, leg_type: "taxi", status: "done", actual_end: "2026-09-22T14:58:00+00:00" },
      { seq: 4, leg_type: "wash", atom: "exterior_wash", status: "current", planned_start: "2026-09-22T15:00:00+00:00", planned_end: "2026-09-22T15:15:00+00:00",
        actual_start: "2026-09-22T15:01:00+00:00", progress_pct: 60, expected_end: "2026-09-22T15:16:00+00:00", eta_source: "plan", over_plan_min: null },
      { seq: 5, leg_type: "taxi", status: "upcoming", planned_start: "2026-09-22T15:16:00+00:00", planned_end: "2026-09-22T15:19:00+00:00" },
      { seq: 6, leg_type: "inspect", atom: "readiness_check", status: "upcoming", planned_start: "2026-09-22T15:25:00+00:00", planned_end: "2026-09-22T15:31:00+00:00" },
      { seq: 7, leg_type: "stage", status: "upcoming", planned_start: "2026-09-22T15:33:00+00:00", planned_end: "2026-09-22T16:30:00+00:00" },
      { seq: 8, leg_type: "depart", status: "upcoming", planned_start: "2026-09-22T16:30:00+00:00", planned_end: "2026-09-22T16:31:00+00:00", overdue_min: null },
    ],
  },
};

const snap = (over: Partial<TwinSnapshot> = {}): TwinSnapshot => ({
  run: { sim_run_id: "r", scenario: "busy_day", status: "running", sim_clock: CLOCK, tick_count: 1, time_scale: 60, seed: 1 },
  legs: [], fleet: { counts: {}, total: 0, vehicles: [] }, stalls_status: [],
  energy: null, bess: null, weather: null, grid: null, counters: {}, recent_events: [], variability: {},
  ...over,
});

const row = (over: Partial<ActivityFeedRow>): ActivityFeedRow => ({
  occurred_at: CLOCK, vehicle_id: VID, display_name: "Waymo-AV-014", action: "stall_assignment", engine: "deterministic",
  target: "", outcome: "enacted", rationale: null, reason: null, ...over,
});

// ── (1) the real cards: honest on what they do not carry ──────────────────────
describe("buildQCard on the captured run's depot cards (116 cars, no soc, no card body)", () => {
  const cards = (run as unknown as { cards_b: QDepotCard[] }).cards_b;
  const built = cards.map((c) => buildQCard({ vehicleId: c.vehicle_id, card: c }));

  it("builds a card for every car and names it by the engine's display name", () => {
    expect(built).toHaveLength(116);
    expect(built.every((q, i) => q.name === cards[i].display_name)).toBe(true);
  });

  it("never turns a missing SoC into a number, and never claims a car is cleared to leave", () => {
    expect(built.filter((q) => q.battery.now !== null)).toHaveLength(0);
    expect(built.filter((q) => q.battery.ofTarget !== null)).toHaveLength(0);
    expect(built.filter((q) => q.leave.cleared !== null)).toHaveLength(0);
    expect(built.every((q) => q.leave.words.includes(DASH))).toBe(true);
    // the target IS published (the engine's one answer, 100)
    expect(built.every((q) => q.battery.target === 100)).toBe(true);
  });

  it("says the steps and services were not published rather than drawing an empty plan", () => {
    expect(built.every((q) => !q.steps.published && q.steps.items.length === 0)).toBe(true);
    expect(built.every((q) => !q.needs.published)).toBe(true);
  });

  it("puts every known state into plain words (counts by state, denominator 116)", () => {
    const words = new Map<string, string>();
    for (const q of built) words.set(q.state.code ?? "", q.state.words);
    expect(words.get("charging_l2")).toBe("Charging");
    expect(words.get("charging_dcfc")).toBe("Fast charging");
    expect(words.get("staged_for_departure")).toBe("Staged to leave");
    expect(built.filter((q) => q.state.words === DASH)).toHaveLength(0);
  });

  it("marks the 19 cars parked awaiting service as in temporary staging", () => {
    const staged = built.filter((q) => q.state.code === "staged_awaiting_service");
    expect(staged).toHaveLength(19);
    expect(staged.every((q) => q.hold?.words.startsWith("In temporary staging"))).toBe(true);
  });
});

// ── (2) a contract-1.4 card ─────────────────────────────────────────────────
describe("buildQCard on a contract-1.4 card", () => {
  const q = buildQCard({ vehicleId: VID, card: DC_CHARGING, snapshot: snap() });

  it("lists the stations in plan order, drives between them folded away", () => {
    expect(q.steps.items.map((s) => `${s.state}:${s.label}`)).toEqual([
      "done:Fast charge", "current:Exterior wash", "upcoming:Readiness check", "upcoming:Staging", "upcoming:Ready to leave",
    ]);
  });

  it("ticks a done step with the time it actually finished", () => {
    const done = q.steps.items[0];
    expect(done.doneAt).toBe("2026-09-22T14:52:00+00:00");
    expect(done.progress).toBeNull();
  });

  it("shows the current station's progress and end time, as the card published them", () => {
    expect(q.now.what).toBe("Exterior wash");
    expect(q.now.place).toBe("wash bay 02");
    expect(q.now.progress).toBe(60);
    expect(q.now.eta).toBe("2026-09-22T15:16:00+00:00");
    expect(q.now.etaSource).toBe("plan");
  });

  it("names each upcoming station from its live booking, with the booked window", () => {
    const insp = q.steps.items[2];
    expect(insp.place).toBe("service bay 03");
    expect(insp.windowKind).toBe("booked");
    expect([insp.from, insp.to]).toEqual(["2026-09-22T15:25:00+00:00", "2026-09-22T15:31:00+00:00"]);
    expect(q.steps.items[3].place).toBe("parking 12");
    // no booking for leaving: its own planned window, and no station invented
    expect(q.steps.items[4].place).toBeNull();
    expect(q.steps.items[4].windowKind).toBe("planned");
    expect(q.next?.label).toBe("Readiness check");
  });

  it("lists the services with done times and who did them", () => {
    expect(q.needs.items.map((n) => `${n.state}:${n.svc}`)).toEqual([
      "done:charge", "done:interior_inspection", "active:exterior_wash", "open:readiness_check",
    ]);
    expect(q.needs.items[1].note).toBe("by the charger's sensors");
  });

  it("is not cleared to leave with services open, even at a full battery (rule 9)", () => {
    expect(q.leave.cleared).toBe(false);
    expect(q.leave.words).toBe("Not ready to leave. 2 services open: exterior wash, readiness check.");
  });

  it("clears to leave only at target with every service done; a deferred service does not hold it", () => {
    const done: QDepotCard = { ...DC_CHARGING, card: { ...DC_CHARGING.card!, needs: [
      { svc: "charge", status: "done" }, { svc: "interior_tidy", status: "deferred" },
    ] } };
    expect(buildQCard({ vehicleId: VID, card: done }).leave.cleared).toBe(true);
    const low = { ...done, soc: 96 };
    const ql = buildQCard({ vehicleId: VID, card: low });
    expect(ql.leave.cleared).toBe(false);
    expect(ql.leave.words).toBe("Not ready to leave. Battery 96% of 100%.");
    // an unknown status is still owed
    const odd: QDepotCard = { ...done, card: { ...done.card!, needs: [{ svc: "charge", status: "queued_for_robot" }] } };
    expect(buildQCard({ vehicleId: VID, card: odd }).leave.cleared).toBe(false);
  });

  it("shows only the last three finished steps the card carries, and says earlier ones exist", () => {
    expect(q.steps.earlierHidden).toBe(true); // three done legs published (two taxis folded)
    const one = { ...DC_CHARGING, card: { ...DC_CHARGING.card!, steps: DC_CHARGING.card!.steps!.slice(3) } };
    expect(buildQCard({ vehicleId: VID, card: one }).steps.earlierHidden).toBe(false);
  });
});

// ── (2b) contract 1.5 (otto-q-core 0592): each step's station, and the bookings OTTO-Q replaced ─────────────
describe("buildQCard on a contract-1.5 card", () => {
  // the same car, with the keys 0592 adds: to_stall_code / to_stall_kind on each step, plan_changes on the vehicle
  const steps15 = DC_CHARGING.card!.steps!.map((s) =>
    s.seq === 2 ? { ...s, to_stall_code: "NASH-DCFC-STALL-04", to_stall_kind: "dcfc" }
      : s.seq === 4 ? { ...s, to_stall_code: "NASH-WASH-02", to_stall_kind: "wash" }
      : s.seq === 6 ? { ...s, to_stall_code: "NASH-SVC-03", to_stall_kind: "service_bay" } : s);
  const DC15: QDepotCard = {
    ...DC_CHARGING,
    plan_changes: [
      { purpose: "inspect", need_atom: "readiness_check", stall_code: "NASH-SVC-01", stall_kind: "service_bay",
        starts_at: "2026-09-22T15:20:00+00:00", ends_at: "2026-09-22T15:26:00+00:00", state: "superseded",
        release_reason: "superseded_by_enacted_same_purpose", booked_at: "2026-09-22T14:10:00+00:00" },
      { purpose: "staging", stall_code: "NASH-STG-W004", stall_kind: "staging", state: "released",
        release_reason: "window_elapsed", booked_at: "2026-09-22T13:50:00+00:00" },
    ],
    card: { ...DC_CHARGING.card!, steps: steps15 },
  };
  const q = buildQCard({ vehicleId: VID, card: DC15, snapshot: snap() });

  it("names a FINISHED step's station from its leg, which no booking carries", () => {
    expect(q.steps.items[0].label).toBe("Fast charge");
    expect(q.steps.items[0].place).toBe("fast charger 04");
  });

  it("marks the step OTTO-Q re-booked, naming the station it replaced, with no feed row needed", () => {
    const insp = q.steps.items.find((s) => s.label === "Readiness check")!;
    expect(insp.place).toBe("service bay 03");
    expect(insp.reassigned).toEqual({ at: null, was: "service bay 01" });
    // a released booking of another kind marks no step
    expect(q.steps.items.filter((s) => s.reassigned)).toHaveLength(1);
  });

  it("lists each replaced or let-go booking under plan changes, in words", () => {
    expect(q.changes.map((c) => c.words)).toEqual([
      "Cancelled: parking W004, time window not used",
      "Replaced: service bay 01 (was 10:20 AM–10:26 AM)",
    ]);
  });

  it("knows a 1.5 card carries 12 finished steps, so three is not 'earlier ones hidden'", () => {
    expect(q.steps.earlierHidden).toBe(false);
    expect(buildQCard({ vehicleId: VID, card: DC_CHARGING }).steps.earlierHidden).toBe(true);
  });

  it("releaseWords is total: a reason it does not know reads as given", () => {
    expect(releaseWords("superseded_by_enacted_other_charger")).toBe("moved to another charger");
    expect(releaseWords("some_new_reason")).toBe("some new reason");
    expect(releaseWords(null)).toBe("replaced");
  });
});

describe("buildQCard: moving, re-assigned, holding", () => {
  it("a car driving between stations is 'on the way to' its next one", () => {
    const steps = DC_CHARGING.card!.steps!.map((s) =>
      s.seq === 4 ? { ...s, status: "done", actual_end: "2026-09-22T15:16:00+00:00" } : s.seq === 5 ? { ...s, status: "current", progress_pct: 30 } : s);
    const q = buildQCard({ vehicleId: VID, card: { ...DC_CHARGING, card: { ...DC_CHARGING.card!, steps } } });
    expect(q.now.what).toBe("On the way to readiness check");
    expect(q.now.place).toBe("service bay 03");
    expect(q.steps.items.find((s) => s.enRoute)?.label).toBe("Readiness check");
    expect(q.steps.items.filter((s) => s.enRoute)).toHaveLength(1);
  });

  it("marks a future step OTTO-Q re-booked, from the car's own decision", () => {
    const feed = [
      row({ action: "reservation_reopt", target: "NASH-SVC-03", occurred_at: "2026-09-22T15:05:00+00:00", rationale: { verb: "rebook", source: "cuopt" } }),
    ];
    const q = buildQCard({ vehicleId: VID, card: DC_CHARGING, feed });
    const insp = q.steps.items.find((s) => s.label === "Readiness check")!;
    expect(insp.reassigned).toEqual({ at: "2026-09-22T15:05:00+00:00", was: null });
    expect(q.steps.items.filter((s) => s.reassigned)).toHaveLength(1);
    expect(q.changes[0].words).toBe("Re-booked to service bay 03");
  });

  it("names the station a re-plan replaced, from the snapshot's amended leg", () => {
    const codes = stallCodeMap([{ id: "svc-1", code: "NASH-SVC-01" }, { id: "svc-3", code: "NASH-SVC-03" }]);
    const leg = (status: string, to: string) => ({
      leg_id: `l-${status}`, vehicle_id: VID, seq: 6, leg_type: "inspect", intent: null, kind: "distribution",
      from_stall: null, to_stall: to, from_x: null, from_y: null, to_x: null, to_y: null,
      start_sim: "2026-09-22T15:25:00+00:00", end_sim: "2026-09-22T15:31:00+00:00", duration_s: 360, status, geometry: "measured",
    });
    const q = buildQCard({ vehicleId: VID, card: DC_CHARGING, stallCodes: codes,
      snapshot: snap({ legs: [leg("amended", "svc-1"), leg("planned", "svc-3")] }) });
    const insp = q.steps.items.find((s) => s.label === "Readiness check")!;
    expect(insp.reassigned?.was).toBe("service bay 01");
    expect(insp.place).toBe("service bay 03");
  });

  it("never marks a step re-assigned without a record that says so", () => {
    const q = buildQCard({ vehicleId: VID, card: DC_CHARGING, snapshot: snap() });
    expect(q.steps.items.filter((s) => s.reassigned)).toHaveLength(0);
    expect(q.changes).toHaveLength(0);
  });

  it("a temporary-hold booking reads as a hold until OTTO-Q re-orchestrates", () => {
    const held: QDepotCard = { ...DC_CHARGING, reservations: [
      { purpose: "temp_hold", state: "active", stall_code: "NASH-STG-04", stall_kind: "staging", ends_at: "2026-09-22T15:40:00+00:00" },
    ] };
    const q = buildQCard({ vehicleId: VID, card: held });
    expect(q.hold).toEqual({ words: "Staging hold until OTTO-Q makes a new plan", place: "parking 04", until: "2026-09-22T15:40:00+00:00" });
  });

  it("a standing wait is a hold; once the car is sent on it is not", () => {
    const wait = row({ action: "stall_assignment", outcome: "noop_no_candidate", rationale: { verb: "hold_no_bay" }, standing: true });
    const q = buildQCard({ vehicleId: VID, card: DC_CHARGING, feed: [row({ occurred_at: "2026-09-22T14:00:00+00:00" }), wait] });
    expect(q.hold?.words).toBe("Waiting: no free bay");
    const sent = row({ occurred_at: "2026-09-22T15:20:00+00:00", rationale: { verb: "admit_wash" } });
    expect(buildQCard({ vehicleId: VID, card: DC_CHARGING, feed: [wait, sent] }).hold).toBeNull();
  });

  it("a standing hold names the kind of space it waits for, from the decision's own row", () => {
    const wash = row({ action: "task_start", outcome: "noop_no_candidate", standing: true,
      rationale: { verb: "hold_no_space", stall_type: "wash_bay", purpose: "wash", need: "exterior_wash" } });
    expect(holdWhy(wash)).toBe("no free wash bay");
    const q = buildQCard({ vehicleId: VID, card: DC_CHARGING, feed: [row({ occurred_at: "2026-09-22T14:00:00+00:00" }), wash] });
    expect(q.hold?.words).toBe("Waiting: no free wash bay");
    expect(holdWhy(row({ outcome: "noop_no_candidate", rationale: { verb: "hold_in_queue", bay_stall_type: "service_bay" } })))
      .toBe("no free service bay");
    // no kind on the row: the verb's own words, as before
    expect(holdWhy(row({ outcome: "noop_no_candidate", rationale: { verb: "hold_no_bay" } }))).toBe("no free bay");
    expect(holdWhy(row({ outcome: "noop_no_candidate", rationale: { verb: "hold_in_staging", stall_type: "staging" } })))
      .toBe("parked until it can leave");
  });

  it("a car parked in staging says what its open required work waits for (otto-q-core 0869)", () => {
    const staged = (atoms: { svc: string; status: string; must_do: boolean }[]) => buildQCard({
      vehicleId: VID,
      snapshot: snap({ fleet: { counts: {}, total: 1, vehicles: [{
        id: VID, av_id: "Waymo-AV-014", make: "Waymo", platform: null, state: "staged_awaiting_service", soc: 99,
        stall_id: null, visit: { visit_id: "v", visit_status: "open", archetype: null, urgency: "standard",
          arrived_at: CLOCK, target_soc: 100, soc_at_arrival: 99, est_charge_min: null, atoms } } as unknown as TwinSnapshot["fleet"]["vehicles"][number]] } }),
    });
    expect(staged([{ svc: "exterior_wash", status: "pending", must_do: true }]).hold?.words)
      .toBe("In temporary staging. It waits for a wash bay.");
    expect(staged([
      { svc: "item_retrieval", status: "pending", must_do: true },
      { svc: "exterior_wash", status: "pending", must_do: true },
      { svc: "software_update", status: "in_progress", must_do: true },
      { svc: "remote_diagnostics", status: "pending", must_do: false },
    ]).hold?.words).toBe("In temporary staging. It waits for a wash bay and a technician.");
    // nothing required is open: the plain words, never an invented reason
    expect(staged([{ svc: "exterior_wash", status: "done", must_do: true }]).hold?.words)
      .toBe("In temporary staging until its next step");
  });

  it("waitsForWords names each place once, in the card's order, and only for open required work", () => {
    expect(waitsForWords([
      { svc: "exterior_wash", state: "open", mustDo: true },
      { svc: "mechanical_pm", state: "open", mustDo: true },
      { svc: "tire_rotation", state: "open", mustDo: true },
      { svc: "charge", state: "active", mustDo: true },
      { svc: "cosmetic_repair", state: "open", mustDo: false },
    ])).toBe("a service bay and a wash bay");
    expect(waitsForWords([{ svc: "software_update", state: "open", mustDo: true },
      { svc: "interior_deep_clean", state: "open", mustDo: true }]))
      .toBe("a fast-charger post for its cabin clean and its software update");
    expect(waitsForWords([{ svc: "unknown_service", state: "open", mustDo: true }])).toBe("");
  });

  it("reads only the visit the car is on (rows before its last departure are another visit)", () => {
    const rows = [
      row({ occurred_at: "2026-09-22T10:00:00+00:00", action: "reservation_reopt", target: "NASH-SVC-03" }),
      row({ occurred_at: "2026-09-22T11:00:00+00:00", action: "redeployment", rationale: { verb: "deploy" } }),
      row({ occurred_at: "2026-09-22T14:00:00+00:00", rationale: { verb: "assign_stall" } }),
    ];
    expect(currentVisitRows(rows).map((r) => r.occurred_at)).toEqual(["2026-09-22T14:00:00+00:00"]);
    expect(buildQCard({ vehicleId: VID, card: DC_CHARGING, feed: rows }).changes).toHaveLength(0);
  });
});

// ── (3) the snapshot alone ──────────────────────────────────────────────────
describe("buildQCard from the twin snapshot alone", () => {
  // the exact visit shape visitWorkflow.test.ts carries (ottoq_twin_snapshot, run 53660b86, 2026-08-11)
  const visit: TwinVisitCard = {
    visit_id: "ea632e4b-ead6-49ab-9e7a-0d37e86625bc", visit_status: "in_progress", archetype: "std_mixed", urgency: "standard",
    arrived_at: "2026-08-11T17:55:28.962438+00:00", target_soc: 89, soc_at_arrival: 42, est_charge_min: 81,
    atoms: [
      { svc: "charge", status: "in_progress", must_do: true, est_min: 81 },
      { svc: "readiness_check", status: "pending", must_do: true, est_min: 3 },
      { svc: "interior_inspection", status: "done", must_do: true, est_min: 3 },
    ],
  };
  const s = snap({ fleet: { counts: {}, total: 1, vehicles: [
    { id: VID, av_id: "twin-sim-014", make: "Waymo", platform: "waymo", state: "charging_dcfc", soc: 61, stall_id: "dc-4", visit },
  ] }, arm: { cycles: [{ cycle_id: "c", stall_id: "dc-4", vehicle_id: VID, direction: "mate", phase: "approach", phase_deadline: null, started_at: null, retry_count: 1 }] } });
  const q = buildQCard({ vehicleId: VID, snapshot: s, stallCodes: stallCodeMap([{ id: "dc-4", code: "NASH-DCFC-STALL-04" }]) });

  it("takes SoC, target and arrival SoC from the twin, and services from the visit's atoms", () => {
    expect(q.battery).toEqual({ now: 61, target: 89, ofTarget: (61 / 89) * 100, onArrival: 42 });
    expect(q.needs.items.map((n) => `${n.state}:${n.svc}:${n.estMin}`)).toEqual([
      "active:charge:81", "open:readiness_check:3", "done:interior_inspection:3",
    ]);
    // the snapshot's atoms carry no done time: the tick has no time rather than an invented one
    expect(q.needs.items[2].doneAt).toBeNull();
  });

  it("says where the car is and what the arm is doing, and that no plan steps were published", () => {
    expect(q.now.what).toBe("Fast charging");
    expect(q.now.place).toBe("fast charger 04");
    expect(q.now.progress).toBeNull();
    expect(q.now.eta).toBeNull();
    expect(q.now.arm).toBe("Charge arm connects (retry 1)");
    expect(q.steps.published).toBe(false);
    expect(q.leave.words).toBe("Not ready to leave. Battery 61% of 89%. 2 services open: charge, readiness check.");
  });
});

describe("the interior clean by the stall's cleaning arm (otto-q-core 0758)", () => {
  // the 0758 keys, key for key: the cards' need carries performed_by and its times; the snapshot's atom robot_stall_id
  const T0 = "2026-10-19T19:00:00+00:00", T1 = "2026-10-19T19:05:48+00:00", MID = "2026-10-19T19:02:54+00:00";
  const tidy = (over: Record<string, unknown> = {}) => ({
    svc: "interior_tidy", status: "in_progress", must_do: true, performed_by: "stall_cabin_robot", started_at: T0, ends_at: T1, ...over,
  });
  const card = (needs: Record<string, unknown>[]): QDepotCard => ({
    vehicle_id: VID, display_name: "Zoox-AV-007", state: "charging_dcfc", soc: 64, target_soc: 100,
    stall: { id: "dc-1", code: "NASH-DCFC-STALL-01", kind: "dcfc" },
    card: { needs: [{ svc: "charge", status: "in_progress", must_do: true }, ...needs] as never },
  });
  const at = (clock: string) => snap({ run: { sim_run_id: "r", status: "running", sim_clock: clock } as never });
  const arm = (phase: string, done = false) => ({ phase, sideA: "left" as const, sideB: "right" as const, done });

  it("is in progress with a meter to the twin's end, and says which side the arm cleans", () => {
    const q = buildQCard({ vehicleId: VID, card: card([tidy()]), snapshot: at(MID), cabinArm: arm("clean_a") });
    expect(q.cabinClean).toEqual({
      state: "in_progress", words: "The arm cleans the left side.", progress: 50, startedAt: T0, endsAt: T1, doneAt: null,
    });
    expect(buildQCard({ vehicleId: VID, card: card([tidy()]), snapshot: at(MID), cabinArm: arm("clean_b") }).cabinClean?.words)
      .toBe("The arm cleans the right side.");
  });

  it("is starting while the doors open and the arm moves to the first side", () => {
    for (const [phase, words] of [
      ["doors_open", "The doors open."], ["swing_a", "The arm moves to the left side."], ["enter_a", "The arm moves to the left side."],
      ["home", "The arm starts when the car is in the stall."],
    ] as const) {
      const q = buildQCard({ vehicleId: VID, card: card([tidy()]), snapshot: at(T0), cabinArm: arm(phase) });
      expect(q.cabinClean?.state).toBe("starting");
      expect(q.cabinClean?.words).toBe(words);
    }
  });

  it("stays in progress, and says so, while the arm moves out and the doors close", () => {
    for (const [phase, words] of [
      ["swing_b", "The arm moves to the right side."], ["exit_b", "The arm moves out of the car."],
      ["return", "The arm moves back to its start position."], ["doors_close", "The doors close."],
    ] as const) {
      const q = buildQCard({ vehicleId: VID, card: card([tidy()]), snapshot: at(MID), cabinArm: arm(phase) });
      expect(q.cabinClean?.state).toBe("in_progress");
      expect(q.cabinClean?.words).toBe(words);
    }
    // the arm home with the cycle played, before the twin closes the step on its next tick
    const q = buildQCard({ vehicleId: VID, card: card([tidy()]), snapshot: at(T1), cabinArm: arm("home", true) });
    expect(q.cabinClean).toMatchObject({ state: "in_progress", words: "The arm is done. The doors are closed.", progress: 100 });
  });

  it("is done with its time once the twin closes the step, and the chip says who did it", () => {
    const q = buildQCard({ vehicleId: VID, card: card([tidy({ status: "done", done_at: T1 })]), snapshot: at(T1) });
    expect(q.cabinClean).toEqual({ state: "done", words: "Done.", progress: null, startedAt: T0, endsAt: T1, doneAt: T1 });
    const chip = q.needs.items.find((n) => n.svc === "interior_tidy")!;
    expect(chip.state).toBe("done");
    expect(chip.note).toBe("by the stall's cleaning arm");
  });

  it("says only that the arm cleans the cabin when no arm is drawn (2D, or no motion driver)", () => {
    const q = buildQCard({ vehicleId: VID, card: card([tidy()]), snapshot: at(MID) });
    expect(q.cabinClean).toMatchObject({ state: "in_progress", words: "The arm cleans the cabin.", progress: 50 });
  });

  it("shows no meter it cannot compute: a missing time is a dash, not 0", () => {
    const q = buildQCard({ vehicleId: VID, card: card([tidy({ ends_at: null })]), snapshot: at(MID), cabinArm: arm("clean_a") });
    expect(q.cabinClean?.progress).toBeNull();
  });

  it("reads the snapshot's atom (robot_stall_id) when the cards have not answered", () => {
    const visit = {
      visit_id: "v", visit_status: "in_progress", archetype: null, urgency: null, arrived_at: T0, target_soc: 100,
      soc_at_arrival: 40, est_charge_min: 24,
      atoms: [{ svc: "interior_tidy", status: "in_progress", must_do: true, est_min: 5, started_at: T0, ends_at: T1, done_at: null, robot_stall_id: "dc-1" }],
    } as TwinVisitCard;
    const s = snap({
      run: { sim_run_id: "r", status: "running", sim_clock: MID } as never,
      fleet: { counts: {}, total: 1, vehicles: [{ id: VID, av_id: "a", make: "Zoox", platform: "zoox", state: "charging_dcfc", soc: 64, stall_id: "dc-1", visit }] },
    });
    const q = buildQCard({ vehicleId: VID, snapshot: s, cabinArm: arm("clean_a") });
    expect(q.cabinClean).toMatchObject({ state: "in_progress", words: "The arm cleans the left side.", progress: 50 });
    expect(q.needs.items[0].note).toBe("by the stall's cleaning arm");
  });

  it("does not draw a technician's tidy as the arm's", () => {
    const q = buildQCard({ vehicleId: VID, card: card([{ svc: "interior_tidy", status: "in_progress", must_do: true }]), snapshot: at(MID), cabinArm: arm("clean_a") });
    expect(q.cabinClean).toBeNull();
    expect(q.needs.items.find((n) => n.svc === "interior_tidy")?.note).toBeNull();
  });
});

describe("a feed reply that is not a list", () => {
  // fixture playback answers an RPC it does not serve with { error }; the card spread it in render and the 3D view fell
  it("draws the card exactly as with no rows, and never throws", () => {
    const feed = { error: "fixture playback" } as unknown as ActivityFeedRow[];
    expect(buildQCard({ vehicleId: VID, feed })).toEqual(buildQCard({ vehicleId: VID, feed: [] }));
  });
});

describe("buildQCard over the recorded live snapshot feed (twinRun.live0922rec)", () => {
  type F = { roster: { id: string; av_id: string; make: string; platform: string; soc: number }[];
    stalls: { id: string; code: string }[]; frames: { t: string; changes: { id: string; state: string; stall_id: string | null }[] }[] };
  const F = live as unknown as F;
  const states = new Map<string, { state: string; stall_id: string | null }>();
  for (const f of F.frames.slice(0, 60)) for (const c of f.changes) states.set(c.id, c);
  const vehicles = F.roster.filter((r) => states.has(r.id) && states.get(r.id)!.state !== "__gone__")
    .map((r) => ({ ...r, state: states.get(r.id)!.state, stall_id: states.get(r.id)!.stall_id }));
  const s = snap({ fleet: { counts: {}, total: vehicles.length, vehicles } });
  const codes = stallCodeMap(F.stalls);
  // the renderer's label, built as TwinMotionDriver builds it (none when the car has no av id)
  const cards = vehicles.map((v) => buildQCard({ vehicleId: v.id, snapshot: s, stallCodes: codes, label: v.av_id ? `${v.av_id} · ${v.make}` : null }));

  it("builds a card per car on the recording, with no visit published (that backend predates it)", () => {
    expect(cards.length).toBeGreaterThan(50);
    expect(cards.every((q) => !q.needs.published && q.leave.cleared === null)).toBe(true);
    // named by the fleet id, or the vehicle id when the recording carries none — never "null"
    expect(cards.every((q, i) => q.name === (vehicles[i].av_id ?? vehicles[i].id))).toBe(true);
  });

  it("names the stall of every car the recording puts in one", () => {
    const inStall = vehicles.filter((v) => v.stall_id && codes.has(v.stall_id));
    const named = cards.filter((q) => q.now.place !== null);
    expect(named).toHaveLength(inStall.length);
    expect(inStall.length).toBeGreaterThan(0);
  });
});

describe("vocabulary", () => {
  it("needState is total, and reads anything unknown as still owed", () => {
    expect(["done", "in_progress", "deferred", "skipped", "pending", "", null, "mystery"].map(needState))
      .toEqual(["done", "active", "deferred", "dropped", "open", "open", "open", "open"]);
  });
  it("stepLabel says which inspection, and uses the station words", () => {
    expect(stepLabel({ leg_type: "inspect", atom: "readiness_check" })).toBe("Readiness check");
    expect(stepLabel({ leg_type: "stage", atom: null })).toBe("Staging");
    expect(stepLabel({ leg_type: "charge_l2" })).toBe("Charge");
  });
});

describe("the robotic wash by the bay's machine (otto-q-core 0746, 0762)", () => {
  const T0 = "2026-10-20T13:40:00+00:00", T1 = "2026-10-20T13:45:00+00:00", MID = "2026-10-20T13:42:30+00:00";
  const inBay = (state: string, clock: string, seat: { since: string | null; ends_at: string | null } | null = { since: T0, ends_at: T1 }) =>
    snap({
      run: { sim_run_id: "r", status: "running", sim_clock: clock } as never,
      fleet: { counts: {}, total: 1, vehicles: [{ id: VID, av_id: "a", make: "Zoox", platform: "zoox", state, soc: 100, stall_id: "wash-2-id", bay_seat: seat }] },
    });

  it("names the pass the machine is on, with a meter to the twin's end", () => {
    const q = buildQCard({ vehicleId: VID, snapshot: inBay("in_wash_bay", MID), bayWash: { phase: "wash_1", interior: false } });
    expect(q.bayWash).toEqual({
      state: "in_progress", title: "Robotic wash", words: "Pass 2 of 6: water jets.", progress: 50, startedAt: T0, endsAt: T1,
    });
    for (const [phase, words] of [
      ["soak", "Pass 1 of 6: pre-soak."], ["wash_2", "Pass 3 of 6: water jets."], ["rinse", "Pass 4 of 6: rinse."],
      ["dry_1", "Pass 5 of 6: air dry."], ["dry_2", "Pass 6 of 6: air dry."],
    ] as const) {
      expect(buildQCard({ vehicleId: VID, snapshot: inBay("in_wash_bay", MID), bayWash: { phase, interior: false } }).bayWash?.words).toBe(words);
    }
  });

  it("is a robotic detail on a detail seat: the wands vacuum the cabin first", () => {
    const q = buildQCard({ vehicleId: VID, snapshot: inBay("in_detail_bay", MID), bayWash: { phase: "vacuum", interior: true } });
    expect(q.bayWash).toMatchObject({ state: "in_progress", title: "Robotic detail", words: "The wands vacuum the cabin." });
  });

  it("is starting while the car stops under the machine, and done once the program is over", () => {
    expect(buildQCard({ vehicleId: VID, snapshot: inBay("in_wash_bay", T0), bayWash: { phase: "settle", interior: false } }).bayWash?.state)
      .toBe("starting");
    expect(buildQCard({ vehicleId: VID, snapshot: inBay("in_wash_bay", T1), bayWash: { phase: "home", interior: false, done: true } }).bayWash)
      .toMatchObject({ state: "done", words: "Done. The car can leave." });
  });

  it("reads the seat's own clock when no machine is drawn (the 2D view)", () => {
    const q = buildQCard({ vehicleId: VID, snapshot: inBay("in_wash_bay", MID) });
    expect(q.bayWash).toMatchObject({ state: "in_progress", title: "Robotic wash", words: "The machine washes the car.", progress: 50 });
  });

  it("shows no meter it cannot compute, and no row for a car in no wash bay", () => {
    expect(buildQCard({ vehicleId: VID, snapshot: inBay("in_wash_bay", MID, { since: T0, ends_at: null }) }).bayWash?.progress).toBeNull();
    expect(buildQCard({ vehicleId: VID, snapshot: inBay("in_service_bay", MID) }).bayWash).toBeNull();
    expect(buildQCard({ vehicleId: VID, snapshot: inBay("charging_dcfc", MID, null) }).bayWash).toBeNull();
  });
});

describe("the service bay seat: what OTTO-Q seated the car for, who does it, and why (otto-q-core 0842, 0843)", () => {
  // Run 52dfc2d3 at 8:16 AM sim (2026-11-17): Tesla-AV-046 seated in NASH-SVC-01 for a fault repair, 8:03 to 8:43 AM.
  // A car on the depot when its run began: no visit, no plan steps, and the cards list no needs for it, so the card
  // read only "In service bay".
  const T0 = "2026-11-17T14:03:50+00:00", T1 = "2026-11-17T14:43:21+00:00", MID = "2026-11-17T14:16:19+00:00";
  const inBay = (
    work: string[] | null, clockAt = MID, soc = 91,
    seat: { why?: Record<string, string> | null; since?: string | null; ends_at?: string | null; brakes?: boolean | null } = {}, state = "in_service_bay",
  ) => snap({
    run: { sim_run_id: "r", status: "running", sim_clock: clockAt } as never,
    fleet: { counts: {}, total: 1, vehicles: [{
      id: VID, av_id: "twin-sim-046", make: "Tesla", platform: "tesla", state, soc, stall_id: "svc-1-id",
      bay_seat: { since: T0, ends_at: T1, work, ...seat },
    }] },
  });
  const DC_BOOT: QDepotCard = {
    vehicle_id: VID, display_name: "Tesla-AV-046", state: "in_service_bay", soc: 91, target_soc: 100,
    stall: { id: "svc-1-id", code: "NASH-SVC-01", kind: "service" },
    reservations: [{ booking_id: "fe95", purpose: "service", state: "active", stall_code: "NASH-SVC-01", stall_kind: "service",
      starts_at: T0, ends_at: T1, need_atom: null, booked_by: "otto_q_enacted" }],
    card: { urgency: null, needs: [], steps: [], current_step: null },
  };

  it("names a fault repair by a technician, with a meter to the seat's end, and says why the car is there", () => {
    const q = buildQCard({ vehicleId: VID, card: DC_BOOT, snapshot: inBay(["fault_repair"]) });
    expect(q.bayService).toMatchObject({
      state: "in_progress", title: "Fault repair", by: "by a technician", words: "A technician repairs the fault.",
      startedAt: T0, endsAt: T1, work: ["fault_repair"],
    });
    expect(q.bayService!.progress).toBeCloseTo((749 / 2371) * 100, 6);
    expect(q.bayService!.why).toBe(`OTTO-Q seated it here at ${clock(T0)} for its fault repair.`);
    // the Now line says what, not "In service bay"
    expect(q.now).toMatchObject({ what: "Fault repair", eta: T1 });
    expect(q.now.progress).toBeCloseTo((749 / 2371) * 100, 6);
  });

  it("lists the seat's work as an open service, so the car is not ready to leave even at a full battery (rule 9)", () => {
    const q = buildQCard({ vehicleId: VID, card: { ...DC_BOOT, soc: 100 }, snapshot: inBay(["sensor_calibration"], MID, 100) });
    expect(q.needs.items).toEqual([expect.objectContaining({ svc: "sensor_calibration", label: "Sensor calibration", state: "active", mustDo: true })]);
    expect(q.leave).toEqual({ cleared: false, words: "Not ready to leave. 1 service open: sensor calibration." });
    // and with no cards at all, the seat alone still holds it
    expect(buildQCard({ vehicleId: VID, snapshot: inBay(["sensor_calibration"], MID, 100) }).leave.cleared).toBe(false);
  });

  it("says the engine's reason per service when the seat carries one", () => {
    const q = buildQCard({ vehicleId: VID, card: DC_BOOT,
      snapshot: inBay(["fault_repair"], MID, 91, { why: { fault_repair: "open faults P0AA6 and U0100, the worst at severity 1" } }) });
    expect(q.bayService!.why).toBe("Fault repair: open faults P0AA6 and U0100, the worst at severity 1.");
  });

  it("is the tire machine's work for a tire job, in the program step's own words", () => {
    const q = buildQCard({ vehicleId: VID, snapshot: inBay(["tire_rotation"]),
      bayTire: { phase: "working", job: "rotation", step: "The portal moves to the rear wheels" } });
    expect(q.bayService).toMatchObject({
      state: "in_progress", title: "Tire rotation", by: "by the bay's tire machine", words: "The portal moves to the rear wheels.",
    });
  });

  it("is starting before the tire machine starts, and done once it is home with the lift down", () => {
    expect(buildQCard({ vehicleId: VID, snapshot: inBay(["tire_replacement"], T0), bayTire: { phase: "home", job: "replacement", step: null } }).bayService)
      .toMatchObject({ state: "starting", words: "The tire machine starts when the car stands on the lift." });
    const done = buildQCard({ vehicleId: VID, snapshot: inBay(["tire_replacement"]), bayTire: { phase: "home", job: "replacement", step: null, done: true } });
    expect(done.bayService).toMatchObject({ state: "done", words: "Done. The machine is home and the lift is down." });
    // a done seat's work is no longer listed as open
    expect(done.needs.items.some((n) => n.svc === "tire_replacement")).toBe(false);
  });

  it("names both when a tire job rides along with a technician's work", () => {
    const q = buildQCard({ vehicleId: VID, snapshot: inBay(["mechanical_pm", "tire_rotation"]),
      bayTire: { phase: "working", job: "rotation", step: "The heads go down to the wheels' height" } });
    expect(q.bayService).toMatchObject({
      title: "Scheduled maintenance and tire rotation", by: "by a technician and the bay's tire machine",
      words: "The heads go down to the wheels' height. A technician does the scheduled maintenance.",
    });
  });

  it("says a technician renews the brakes on a maintenance seat that renews them, with the tire machine parked (0870)", () => {
    const why = { mechanical_pm: "brake wear 81%, at or over the 80% line: a technician renews the brakes" };
    const q = buildQCard({ vehicleId: VID, snapshot: inBay(["mechanical_pm"], MID, 91, { brakes: true, why }) });
    expect(q.bayService).toMatchObject({
      title: "Scheduled maintenance and brake renewal", by: "by a technician", brakes: true,
      words: "A technician renews the brakes and does the scheduled maintenance. The tire machine stays parked.",
      why: "Scheduled maintenance: brake wear 81%, at or over the 80% line: a technician renews the brakes.",
    });
    // with a tire job on the same seat, the machine does it first and then parks its arms for the brakes
    const both = buildQCard({ vehicleId: VID, snapshot: inBay(["mechanical_pm", "tire_rotation"], MID, 91, { brakes: true }),
      bayTire: { phase: "working", job: "rotation", step: "The heads go down to the wheels' height" } });
    expect(both.bayService).toMatchObject({
      title: "Scheduled maintenance, tire rotation and brake renewal", by: "by a technician and the bay's tire machine",
      words: "The heads go down to the wheels' height. A technician renews the brakes when the tire machine has parked its arms, and does the scheduled maintenance.",
    });
    // a seat that does not renew them, or carries no flag (a snapshot from before 0870), reads as before
    for (const seat of [{ brakes: false }, {}]) {
      expect(buildQCard({ vehicleId: VID, snapshot: inBay(["mechanical_pm"], MID, 91, seat) }).bayService)
        .toMatchObject({ title: "Scheduled maintenance", words: "A technician does the scheduled maintenance.", brakes: false });
    }
    // the flag means nothing without maintenance on the seat
    expect(buildQCard({ vehicleId: VID, snapshot: inBay(["fault_repair"], MID, 91, { brakes: true }) }).bayService)
      .toMatchObject({ title: "Fault repair", words: "A technician repairs the fault.", brakes: false });
  });

  it("shows no row for a car in no service bay, and no meter it cannot compute", () => {
    expect(buildQCard({ vehicleId: VID, snapshot: inBay(["fault_repair"], MID, 91, {}, "in_wash_bay") }).bayService).toBeNull();
    expect(buildQCard({ vehicleId: VID, snapshot: inBay(["fault_repair"], MID, 91, { ends_at: null }) }).bayService?.progress).toBeNull();
    // a seat that names no work still says it is service work, and who does it
    expect(buildQCard({ vehicleId: VID, snapshot: inBay(null) }).bayService).toMatchObject({ title: "Service", by: "by a technician" });
  });
});
