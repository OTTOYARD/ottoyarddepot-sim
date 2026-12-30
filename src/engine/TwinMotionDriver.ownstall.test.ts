// ============================================================================
// EACH CAR IN ITS OWN STALL: the rule the recorded-day page turns on (TwinMotionDriver.waitForOwnStall).
//
// The twin moves a chain of cars in one tick: A leaves stall X, B takes X. When B is read first, A still stands in X. The
// driver then gives B the first free stall of the pool, and its stability bias keeps B there. With 116 cars that is rare.
// Measured on a recorded evening with 600 cars (lab run 3f91740a, 45 sim-minutes at 8x): 597 of 5,404 parked car-ticks,
// 11%, in a stall the twin had not given; with the rule on, 1 of 5,405. docs/RECORDED-DAY.md, "Each car in its own stall".
//
// The live twin keeps the old behaviour: its motion budgets (motionAudit.replay.test.ts) were measured with it, and the rule
// costs more turns than they allow on one of the recorded runs. The first case below holds that.
// ============================================================================
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { twinMotionDriver } from "./TwinMotionDriver";
import { useDepotStore } from "@/store/depotStore";
import { useVehicleStore } from "@/store/vehicleStore";
import type { TwinSnapshot } from "@/lib/ottoTwin";

type Car = { id: string; state: string; stall_id?: string | null };

/** One read of the twin, `minute` minutes into the hour. */
function snap(minute: number, vehicles: Car[]): TwinSnapshot {
  return {
    run: { sim_run_id: "t", scenario: "t", status: "running", sim_clock: `2026-09-02T10:${String(minute).padStart(2, "0")}:00+00:00`, tick_count: minute, time_scale: 1, seed: 1 },
    fleet: { counts: {}, total: vehicles.length, vehicles: vehicles.map((v) => ({ av_id: v.id, make: "x", stall_id: null, soc: 50, platform: "waymo", ...v })) },
    stalls_status: [], energy: null, bess: null, weather: null, grid: null, counters: {}, recent_events: [], variability: {},
  } as unknown as TwinSnapshot;
}
const at = (id: string) => useVehicleStore.getState().vehicles.find((v) => v.id === id)?.assignedStall;
const show = (minute: number, cars: Car[]) => twinMotionDriver.reconcile(snap(minute, cars));

let S: string[], X: string, Y: string;
beforeEach(() => {
  twinMotionDriver.clear();
  useVehicleStore.getState().reset();
  useDepotStore.getState().regenerateStalls(10, 30, 3, 113, 2);
  const stalls = useDepotStore.getState().stalls, names = (twinMotionDriver as unknown as { twinStall: Map<string, string> }).twinStall;
  S = stalls.filter((s) => s.type === "staging").map((s) => s.id).slice(20, 24);
  [X, Y] = stalls.filter((s) => s.type === "dcfc").sort((a, b) => a.position.y - b.position.y).map((s) => s.id);
  S.forEach((s, i) => names.set(`s${i}`, s));
  names.set("x", X);
  names.set("y", Y);
});
afterEach(() => twinMotionDriver.waitForOwnStall(false));

// B is at the gate for the stall that A leaves in the same tick, and the twin lists B first
const before: Car[] = [{ id: "A", state: "staged_awaiting_service", stall_id: "s0" }];
const after: Car[] = [{ id: "B", state: "arrived_at_gate", stall_id: "s0" }, { id: "A", state: "charging_dcfc", stall_id: "x" }];

describe("the live twin, with the rule off", () => {
  it("gives a car the first free stall when its own is still taken, and the car keeps it", () => {
    show(0, before);
    show(1, after);
    const first = at("B");
    expect(first).toMatch(/^STAGE-/);
    expect(first).not.toBe(S[0]);
    show(2, after);
    expect(at("B")).toBe(first);
  });
});

describe("a recorded day, with the rule on", () => {
  beforeEach(() => twinMotionDriver.waitForOwnStall(true));

  it("holds the arrival until the car before it has left, then gives it the stall that the twin names", () => {
    show(0, before);
    show(1, after);
    expect(at("A")).toBe(X);
    expect(at("B")).toBeUndefined();   // at the gate: not drawn yet, and in nobody else's stall
    show(1, after);
    expect(at("B")).toBe(S[0]);
  });

  it("keeps a parked car where it is while its next stall is taken, and drives it there when the stall is free", () => {
    show(0, [{ id: "B", state: "staged_awaiting_service", stall_id: "s1" }, { id: "A", state: "staged_awaiting_service", stall_id: "s0" }]);
    // B goes to a charger and comes back to the stall of A, which leaves in the same tick
    show(1, [{ id: "B", state: "charging_dcfc", stall_id: "y" }, { id: "A", state: "staged_awaiting_service", stall_id: "s0" }]);
    expect(at("B")).toBe(Y);
    show(2, [{ id: "C", state: "charging_dcfc", stall_id: "y" }, { id: "B", state: "charging_dcfc", stall_id: "y" }, { id: "A", state: "staged_awaiting_service", stall_id: "s0" }]);
    expect(at("C")).toBeUndefined();
    expect(at("B")).toBe(Y);
  });

  it("waits no longer than two more ticks: a car always gets a place", () => {
    const both: Car[] = [...before, { id: "B", state: "arrived_at_gate", stall_id: "s0" }];
    show(0, before);
    show(1, both);
    show(1, both);                     // the same tick, read again: not a longer wait
    expect(at("B")).toBeUndefined();
    show(2, both);
    expect(at("B")).toBeUndefined();
    show(3, both);
    expect(at("B")).toMatch(/^STAGE-/);
    expect(at("B")).not.toBe(S[0]);
    expect(at("A")).toBe(S[0]);
  });

  it("moves a car out of a stall that the driver chose, once the stall that the twin names is free", () => {
    const both: Car[] = [...before, { id: "B", state: "staged_awaiting_service", stall_id: "s0" }];
    show(0, before);
    for (const m of [1, 2, 3]) show(m, both);
    const guess = at("B");
    expect(guess).not.toBe(S[0]);
    show(4, [{ id: "A", state: "charging_dcfc", stall_id: "x" }, { id: "B", state: "staged_awaiting_service", stall_id: "s0" }]);
    expect(at("A")).toBe(X);
    expect(at("B")).toBe(S[0]);
  });

  it("takes a stall that the twin names for another car last", () => {
    // B has no stall in the twin. The first stall of the pool is the one the twin gives C, which is read after B.
    show(0, [{ id: "B", state: "arrived_at_gate" }]);
    const first = at("B")!;
    twinMotionDriver.clear();
    useVehicleStore.getState().reset();
    (twinMotionDriver as unknown as { twinStall: Map<string, string> }).twinStall.set("first", first);
    show(0, [{ id: "B", state: "arrived_at_gate" }, { id: "C", state: "arrived_at_gate", stall_id: "first" }]);
    expect(at("C")).toBe(first);
    expect(at("B")).toMatch(/^STAGE-/);
    expect(at("B")).not.toBe(first);
  });
});
