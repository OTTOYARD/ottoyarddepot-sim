// recordedDay.test.ts: a recorded day read back is the day the lab recorded, at any minute and from either side.
import { describe, expect, it } from "vitest";
import { CAR_GROUPS, DayError, groupOf, readDay, type DayFile } from "./recordedDay";

const RUN = "733cce1e-3826-4e4c-83f5-f821c7734c8b";
/** Four cars, three stalls, four ticks a minute apart. Car 0 charges, 1 comes home and waits, 2 is ready then leaves, 3 stays out. */
const FILE = {
  v: 1, name: "test-4", run: RUN, seed: 7, fleet: 4, from: "2026-09-02T11:00:00+00:00", step_s: 60,
  arm: { cycle_overhead_seconds: 18.5 },
  layout: { depot: {}, structures: [], stalls: [{ id: "post-1", code: "NASH-DCFC-STALL-01", type: "dcfc" }, { id: "bay-1", code: "NASH-WASH-01", type: "wash_bay" }, { id: "rest-1", code: "NASH-STAGE-01", type: "staging" }] },
  cars: [["a", "AV-1", "Zoox", "Zoox", "zoox", 0], ["b", "AV-2", "Waymo", null, "ojai", -1], ["c", "AV-3", "Tesla", "Cybercab", "cybercab", -1], ["d", "AV-4", "Tesla", "Cybercab", "cybercab", -1]],
  ports: [{ side: "left" }],
  states: ["charging_dcfc", "en_route_to_depot", "staged_for_departure", "deployed", "arrived_at_gate", "in_wash_bay", "a_state_of_next_year"],
  score: { charge_wait: { n: 1 } },
  ticks: [
    // [seconds, asked, [car, state, stall, battery]…, seats and arm work, legs, stalls]
    [0, 3, [0, 0, 0, 12, 1, 1, -1, 9, 2, 2, 2, 100, 3, 3, -1, -1],
      [[0, null, [{ svc: "interior_clean", status: "in_progress", performed_by: "clean_arm", started_at: -30, ends_at: 240, robot_stall_id: 0 }]]],
      [[0, 1, 1, "to_depot", "return", "travel", -1, 2, -300, 60, 360, "straight"]],
      [[0, { status: "occupied", vehicle_id: 0, tethered: true, tether_direction: "charging" }], [2, { status: "occupied", vehicle_id: 2 }]]],
    [60, 2, [0, 0, 0, 14, 1, 4, -1, 8], [], [[0]], []],
    [120, null, [1, 5, 1, 8, 2, 3, -1, 100], [[1, { since: 100, ends_at: 400 }, null]], [], [[1, { status: "occupied", vehicle_id: 1, reserved_by: 3 }], [2, { status: "available" }]]],
    [180, 4, [1, 6, 2, 8], [], [], [[1]]],
  ],
} as unknown as DayFile;
const copy = () => JSON.parse(JSON.stringify(FILE)) as DayFile;

describe("readDay", () => {
  it("says what is wrong with a file that is not a day", () => {
    for (const bad of [null, "text", {}, { v: 2 }]) expect(() => readDay(bad)).toThrow("This file is not a recorded day.");
    expect(() => readDay({ ...copy(), ticks: [] })).toThrow(DayError);
    expect(() => readDay({ ...copy(), layout: { stalls: [] } })).toThrow("The recorded day is not complete.");
    expect(() => readDay({ ...copy(), from: "soon" })).toThrow("The recorded day has no start time.");
  });

  it("counts every car once at every tick, and puts a state it does not know with the cars that wait", () => {
    const d = readDay(copy());
    expect([d.ticks, d.fleet]).toEqual([4, 4]);
    const row = (k: number) => Object.fromEntries(CAR_GROUPS.map((g) => [g, d.count(k, g)]));
    expect(row(0)).toEqual({ out: 1, home: 1, waiting: 0, charging: 1, bay: 0, ready: 1 });
    expect(row(1)).toEqual({ out: 1, home: 0, waiting: 1, charging: 1, bay: 0, ready: 1 });
    expect(row(2)).toEqual({ out: 2, home: 0, waiting: 0, charging: 1, bay: 1, ready: 0 });
    expect(row(3)).toEqual({ out: 2, home: 0, waiting: 1, charging: 1, bay: 0, ready: 0 });
    expect(groupOf("a_state_of_next_year")).toBe("waiting"); // never "ready" by default
    expect([0, 1, 2, 3].map((k) => d.onSite(k))).toEqual([2, 3, 2, 2]);
  });

  it("keeps what the recording does not say apart from zero", () => {
    const d = readDay(copy());
    expect([...d.asked]).toEqual([3, 2, -1, 4]);
    expect(d.batteryAt(0, 3)).toBeNull();
    expect(d.batteryAt(0, 0)).toBe(12);
    expect(d.batteryAt(3, 0)).toBe(14); // unchanged since the second tick
    const s = d.snapshot(0, "1", 8);
    expect(Number.isNaN(s.fleet.vehicles[3].soc)).toBe(true);
    expect(s.fleet.vehicles[0].visit!.atoms).toHaveLength(1);
    expect(s.fleet.vehicles[1].visit).toBeUndefined(); // not published, which is not "no visit"
  });

  it("says how many cars riders ask for: all of them where the file has that, else the engine's target", () => {
    const d = readDay(copy()), all = readDay({ ...copy(), riders: [3, 2, 5, 6] });
    expect([0, 1, 2, 3].map((k) => d.riders(k))).toEqual([3, 2, null, 4]);          // not read at the third tick, which is not zero
    expect([0, 1, 2, 3].map((k) => all.riders(k))).toEqual([3, 2, 5, 6]);
    expect([d.mostCars, all.mostCars]).toEqual([4, 6]);                              // never under the fleet
  });

  it("counts the jobs that began up to a moment, and none that began later", () => {
    // [seconds, kind, minutes waited, car], not in order: a wash at 60 s, charges at 0 s and 120 s
    const d = readDay({ ...copy(), jobs: [[120, 0, 31, 1], [0, 0, 3, 0], [60, 1, 12, 2]] });
    expect(d.jobs.map((j) => j[0])).toEqual([0, 60, 120]);
    expect([-1, 0, 59, 60, 119.9, 120, 9999].map((s) => d.jobsBy(s))).toEqual([0, 1, 1, 2, 2, 3, 3]);
    expect(d.soFar(59)).toEqual({ jobs: 1, charges: 1, chargeWait: 3, longest: 3, over30: 0 });
    expect(d.soFar(60)).toEqual({ jobs: 2, charges: 1, chargeWait: 3, longest: 12, over30: 0 });       // a wash is not a charge
    expect(d.soFar(180)).toEqual({ jobs: 3, charges: 2, chargeWait: 17, longest: 31, over30: 1 });
    expect(readDay(copy()).soFar(180)).toEqual({ jobs: 0, charges: 0, chargeWait: null, longest: null, over30: 0 });
  });

  it("reads the chargers' power and the fleet's battery, and says when there is none", () => {
    const d = readDay({ ...copy(), kw: [0, 150, 300, 299] });
    expect([0, 1, 2, 3].map((k) => d.kwAt(k))).toEqual([0, 150, 300, 299]);
    expect(readDay(copy()).kwAt(1)).toBeNull();
    expect(d.battery[0]).toBeCloseTo((12 + 9 + 100) / 3, 4);      // car 3 has none, and is not counted as empty
    const none = copy();
    none.ticks[0][2] = [0, 0, 0, -1, 1, 1, -1, -1, 2, 2, 2, -1, 3, 3, -1, -1];
    expect(readDay(none).battery[0]).toBeNaN();
  });

  it("finds the tick of a clock time", () => {
    const d = readDay(copy());
    expect([-5, 0, 59.9, 60, 119, 180, 9999].map((s) => d.tickAt(s))).toEqual([0, 0, 0, 1, 1, 3, 3]);
    expect(new Date(d.clockMs(1)).toISOString()).toBe("2026-09-02T11:01:00.000Z");
  });
});

describe("a tick as the yard reads it", () => {
  it("carries the engine's own stalls, clocks, legs, holds and arm work, under real ids", () => {
    const s = readDay(copy()).snapshot(0, "1", 8);
    expect(s.run).toMatchObject({ sim_run_id: `${RUN}#1`, status: "running", speed_x: 8, tick_count: 0, sim_clock: "2026-09-02T11:00:00.000Z" });
    expect(s.fleet.counts).toEqual({ charging_dcfc: 1, en_route_to_depot: 1, staged_for_departure: 1, deployed: 1 });
    expect(s.fleet.vehicles.map((v) => [v.id, v.state, v.stall_id])).toEqual([["a", "charging_dcfc", "post-1"], ["b", "en_route_to_depot", null], ["c", "staged_for_departure", "rest-1"], ["d", "deployed", null]]);
    expect(s.fleet.vehicles[0].port).toEqual({ side: "left" });
    expect(s.fleet.vehicles[0].visit!.atoms[0]).toMatchObject({ svc: "interior_clean", started_at: "2026-09-02T10:59:30.000Z", ends_at: "2026-09-02T11:04:00.000Z", robot_stall_id: "post-1", cabin_stop_stall_id: null });
    expect(s.legs![0]).toMatchObject({ vehicle_id: "b", kind: "travel", from_stall: null, to_stall: "rest-1", end_sim: "2026-09-02T11:01:00.000Z", status: "active" });
    expect(s.stalls_status!.find((x) => x.id === "post-1")).toMatchObject({ status: "occupied", vehicle_id: "a", tethered: true });
  });

  it("drops what ended: the leg, the arm's work of a car that changed, the hold on a stall", () => {
    const d = readDay(copy());
    expect(d.snapshot(1, "1", 8).legs).toEqual([]);
    expect(d.snapshot(1, "1", 8).fleet.vehicles[0].visit).toBeUndefined();
    const two = d.snapshot(2, "1", 8);
    expect(two.fleet.vehicles[1].bay_seat).toEqual({ since: "2026-09-02T11:01:40.000Z", ends_at: "2026-09-02T11:06:40.000Z" });
    expect(two.stalls_status!.find((x) => x.id === "bay-1")).toMatchObject({ vehicle_id: "b", reserved_by: "d" });
    const three = d.snapshot(3, "1", 8);
    expect(three.fleet.vehicles[1].bay_seat).toBeNull();
    expect(three.stalls_status!.map((x) => x.id).sort()).toEqual(["post-1", "rest-1"]);
  });

  it("is the same tick whether the day played up to it, jumped back to it or opened on it", () => {
    const played = readDay(copy()), jumped = readDay(copy());
    for (let k = 0; k < 4; k++) {
      const a = played.snapshot(k, "v", 3);
      jumped.snapshot(3, "v", 3);
      expect(jumped.snapshot(k, "v", 3)).toEqual(a);
      expect(readDay(copy()).snapshot(k, "v", 3)).toEqual(a);
    }
  });

  it("says the clock between two ticks, and names each showing", () => {
    const s = readDay(copy()).snapshot(1, "4", 3, 90);
    expect(s.run).toMatchObject({ sim_run_id: `${RUN}#4`, sim_clock: "2026-09-02T11:01:30.000Z", tick_count: 1, speed_x: 3 });
  });
});
