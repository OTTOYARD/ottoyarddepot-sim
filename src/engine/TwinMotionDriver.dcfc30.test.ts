// ============================================================================
// THE 30-POST BUILD THROUGH THE MOTION DRIVER (otto-q-core 0763 after 0759, Chase's
// call of 2026-10-21: every L2 swapped for a robotic fast charger).
//
// Handed a twin layout with canopies B and C re-striped (30 fast chargers, no standard
// charger), the driver must:
//   · switch the renderer to the 30-post build and regenerate the depot with no L2;
//   · map each twin fast charger to the renderer stall standing where it stands;
//   · dock cars on canopy C's new fast chargers exactly, in two waves, the second driving
//     in past the first's parked bodies, touching no parked car and no structure — and the
//     same on canopy B, whose east column now shares its gap lane with canopy C's fast
//     chargers rather than its L2s;
//   · go from the 20-post build to this one, and back to as built, on the layout alone.
// ============================================================================
import { describe, it, expect, afterAll } from "vitest";
import { twinMotionDriver } from "./TwinMotionDriver";
import { useDepotStore } from "@/store/depotStore";
import { CHARGER_BUILDS, chargerBuild, setChargerBuild } from "@/lib/chargerBuild";
import { CANOPIES, planFromDbFeet } from "@/lib/sitePlan";
import { dockCanopyInWaves, twinLayout } from "./__fixtures__/buildout";
import { HALL_WALL_T, bodyHitsBox, boxOf, hallDoors } from "@/lib/structurePlan";
import { doorShut, type DoorLine } from "./motion/hallDoorGate";
import served from "./__fixtures__/twinLayout.served1203.json";

// A docking run drives every car to its stall against every structure in the depot, so it is a heavy test.
// On CI the full depot took 2.7 s before the canopy plant joined the structure set (ottoyarddepot-sim
// PR #177), 4.3 s after it, and over vitest's default 5 s on a slower runner. Like the repo's other heavy
// motion tests it carries its own limit; the assertions are unchanged.
const DOCKING_TIMEOUT_MS = 60_000;

afterAll(() => {
  setChargerBuild("as_built");
  useDepotStore.getState().regenerateStalls(10, 30, 3, 115, 2);
});

describe("the 30-post build, drawn because the twin's layout has it", () => {
  it("switches to it from the layout's census, draws no L2, and maps every fast charger by where it stands", () => {
    twinMotionDriver.clear();
    expect(chargerBuild()).toBe("as_built");
    // the layout endpoint (ottoq_twin_depot_layout) serves every stall at the depot, so it also serves the ten spaces
    // 0759 and 0763 retire: stall_type parking, no position. The renderer draws none of them and counts none.
    const retired = Array.from({ length: 10 }, (_, i) => ({
      id: `twin-retired-${i}`, code: `NASH-L2-STALL-${i < 5 ? 11 + i : 26 + i}`, type: "parking", x: null, y: null,
    }));
    const layout = [...twinLayout(30, 0), ...retired];
    expect(layout.filter((s) => s.type === "l2")).toEqual([]);
    twinMotionDriver.setTwinStallMap(layout);
    for (const r of retired) expect(twinMotionDriver.rendererStallFor(r.id), r.code).toBeUndefined();
    expect(chargerBuild()).toBe("dcfc30");
    const stalls = useDepotStore.getState().stalls;
    expect(stalls.filter((s) => s.type === "dcfc").length).toBe(CHARGER_BUILDS.dcfc30.dcfc);
    expect(stalls.filter((s) => s.type === "l2").length).toBe(0);
    for (const t of layout.filter((s) => s.type === "dcfc")) {
      expect(twinMotionDriver.rendererStallFor(t.id), t.code).toBe(t.code.slice(5));
    }
  });

  // The test above hands the driver a layout built FROM the renderer's own site plan, so it
  // cannot see the database disagree with the renderer. This one is the twin's layout as
  // served (2026-12-03, after 0759, 0763 and 0853, which moved canopies A and B west with the
  // site plan): every fast charger maps to the renderer stall its code names, that stall stands
  // where the database stands it, on the canopy the database names, at the database's heading.
  // The 2026-11-02 recording (twinLayout.served1102.json) stands canopies A and B where they
  // stood before; the traffic test maps both worlds to the same stalls.
  it("maps the layout as the twin serves it: every fast charger to the renderer stall standing where it stands", () => {
    twinMotionDriver.clear();
    setChargerBuild("as_built");
    useDepotStore.getState().regenerateStalls(10, 30, 3, 115, 2);
    twinMotionDriver.setTwinStallMap(served.stalls);
    expect(chargerBuild()).toBe("dcfc30");
    const byId = new Map(useDepotStore.getState().stalls.map((s) => [s.id, s]));
    const canopyOf: Record<string, string> = { "CANOPY-01": "A", "CANOPY-02": "B", "CANOPY-03": "C" };
    const fast = served.stalls.filter((s) => s.type === "dcfc");
    expect(fast.length).toBe(30);
    for (const t of fast) {
      const rid = twinMotionDriver.rendererStallFor(t.id);
      expect(rid, t.code).toBe(`DCFC-${t.code.slice(-2)}`);
      const r = byId.get(rid!)!;
      const p = planFromDbFeet(t.x!, t.y!);
      expect(Math.hypot(p.x - r.position.x, p.y - r.position.y), t.code).toBeLessThan(0.01);
      const under = CANOPIES.reduce((b, c) => (Math.abs(c.cx - r.position.x) < Math.abs(b.cx - r.position.x) ? c : b));
      expect(under.id, t.code).toBe(canopyOf[t.canopy!]);
      expect(r.position.angle, t.code).toBe(t.heading);
    }
    // the ten spaces 0759 and 0763 retired (parking, no position) are drawn as nothing
    const retired = served.stalls.filter((s) => s.type === "parking");
    expect(retired.length).toBe(10);
    for (const t of retired) expect(twinMotionDriver.rendererStallFor(t.id), t.code).toBeUndefined();
  });

  for (const [canopy, name] of [[2, "C"], [1, "B"]] as const) {
    it(`docks every car sent to canopy ${name}'s fast chargers, past parked ones, touching no car and no structure`, () => {
      twinMotionDriver.clear();
      twinMotionDriver.setTwinStallMap(twinLayout(30, 0));
      const r = dockCanopyInWaves(canopy, "dcfc30");
      expect(r.canopyStalls.length).toBe(10);
      expect(r.notDocked).toEqual([]);
      for (const v of r.secondWave) {
        expect(v.moved, v.id).toBe(true);
        expect(v.farthest, v.id).toBeGreaterThan(40);
      }
      expect(r.touches).toEqual([]);
      expect(r.hits).toEqual([]);
    }, DOCKING_TIMEOUT_MS);
  }

  it("opens each hall door for its car: with the doors working, no car's body is ever across a door that is down", () => {
    twinMotionDriver.clear();
    twinMotionDriver.setTwinStallMap(twinLayout(30, 0));
    const doors: DoorLine[] = hallDoors().map((d) => ({ stallId: d.stallId, x: d.x, y0: d.y0, y1: d.y1, inward: d.side === "W" ? 1 : -1 }));
    // each door's opening as a solid, the wall's thickness deep
    const boxes = doors.map((d) => boxOf({ x0: Math.min(d.x, d.x + d.inward * HALL_WALL_T), x1: Math.max(d.x, d.x + d.inward * HALL_WALL_T), y0: d.y0, y1: d.y1 }));
    let crossings = 0, shutOnACar = 0, everShut = 0, everOpen = 0;
    const r = dockCanopyInWaves([0, 1, 2], "dcfc30-doors", (bodies) => {
      const cars = twinMotionDriver.hallDoorCars();
      doors.forEach((d, i) => {
        const shut = doorShut("working", d, cars);
        if (shut) everShut++; else everOpen++;
        for (const b of bodies) {
          if (Math.abs(b.x - d.x) > 8 || Math.abs(b.y - (d.y0 + d.y1) / 2) > 12) continue;
          if (!bodyHitsBox({ x: b.x, y: b.y, heading: b.h }, boxes[i], 0)) continue;
          crossings++;
          if (shut) shutOnACar++;
        }
      });
    });
    expect(r.notDocked).toEqual([]);
    console.log(`HALL doors: ${crossings} samples of a body across a door line, ${shutOnACar} with that door down; door-samples down ${everShut}, open ${everOpen}`);
    expect(crossings).toBeGreaterThan(100);
    expect(shutOnACar).toBe(0);
    expect(everShut).toBeGreaterThan(everOpen);            // a door is down most of the time: it opens for its car only
  }, DOCKING_TIMEOUT_MS);

  it("backs 20 of 30 cars out through their doors, past the 10 that stay: no wall, no car, no door that is down", () => {
    twinMotionDriver.clear();
    twinMotionDriver.setTwinStallMap(twinLayout(30, 0));
    const doors: DoorLine[] = hallDoors().map((d) => ({ stallId: d.stallId, x: d.x, y0: d.y0, y1: d.y1, inward: d.side === "W" ? 1 : -1 }));
    const boxes = doors.map((d) => boxOf({ x0: Math.min(d.x, d.x + d.inward * HALL_WALL_T), x1: Math.max(d.x, d.x + d.inward * HALL_WALL_T), y0: d.y0, y1: d.y1 }));
    let crossings = 0, shutOnACar = 0;
    const r = dockCanopyInWaves([0, 1, 2], "dcfc30-leave", (bodies) => {
      const cars = twinMotionDriver.hallDoorCars();
      doors.forEach((d, i) => {
        for (const b of bodies) {
          if (Math.abs(b.x - d.x) > 8 || Math.abs(b.y - (d.y0 + d.y1) / 2) > 12) continue;
          if (!bodyHitsBox({ x: b.x, y: b.y, heading: b.h }, boxes[i], 0)) continue;
          crossings++;
          if (doorShut("working", d, cars)) shutOnACar++;
        }
      });
    }, { leave: true });
    console.log(`HALL back-out: ${r.left} of 20 left; least moving car to wall ${(r.hallGap * 0.4785).toFixed(2)} m (${r.hallGapAt}); ${crossings} door-line samples, ${shutOnACar} with the door down; hits ${r.hits.length}, touches ${r.touches.length}`);
    expect(r.notDocked).toEqual([]);
    expect(r.left).toBe(20);
    expect(r.hits).toEqual([]);
    expect(r.touches).toEqual([]);
    expect(crossings).toBeGreaterThan(250);                // in and out
    expect(shutOnACar).toBe(0);
    expect(r.hallGap * 0.4785).toBeGreaterThanOrEqual(0.3);
    // the longest fleet vehicle with the widest one's width, on the same paths in and out
    console.log(`HALL largest fleet body to a wall, in and out: ${(r.hallGapFleetMax * 0.4785).toFixed(2)} m`);
    expect(r.hallGapFleetMax * 0.4785).toBeGreaterThanOrEqual(0.3);
  }, DOCKING_TIMEOUT_MS);

  it("docks a full depot: thirty cars on thirty posts, every canopy's second wave driving in at once", () => {
    twinMotionDriver.clear();
    twinMotionDriver.setTwinStallMap(twinLayout(30, 0));
    const r = dockCanopyInWaves([0, 1, 2], "dcfc30-full");
    expect(r.canopyStalls.length).toBe(30);
    expect(r.notDocked).toEqual([]);
    expect(r.secondWave.length).toBe(18);
    for (const v of r.secondWave) expect(v.moved, v.id).toBe(true);
    // the charging halls: the least a moving car's body kept from a wall, through its own door or along the lane
    console.log(`HALL least moving car to wall ${(r.hallGap * 0.4785).toFixed(2)} m (${r.hallGapAt})`);
    expect(r.hallGap * 0.4785).toBeGreaterThanOrEqual(0.3);
    expect(r.touches).toEqual([]);
    expect(r.hits).toEqual([]);
  }, DOCKING_TIMEOUT_MS);

  it("goes from the 20-post build to this one and back to as built, on the layout alone", () => {
    twinMotionDriver.clear();
    twinMotionDriver.setTwinStallMap(twinLayout(20, 15));
    expect(chargerBuild()).toBe("dcfc20");
    twinMotionDriver.setTwinStallMap(twinLayout(30, 0));
    expect(chargerBuild()).toBe("dcfc30");
    twinMotionDriver.setTwinStallMap(twinLayout(10, 30));
    expect(chargerBuild()).toBe("as_built");
    const stalls = useDepotStore.getState().stalls;
    expect(stalls.filter((s) => s.type === "dcfc").length).toBe(10);
    expect(stalls.filter((s) => s.type === "l2").length).toBe(30);
  });
});
