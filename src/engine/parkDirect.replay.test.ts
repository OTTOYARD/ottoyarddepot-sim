// ============================================================================
// PARK DIRECT — a car bound for a staging stall turns straight into it.
//
// The founder, 2026-10-01: "they go past their designated stall first and then
// come back to it and park ... Literally what it looks like is reverse and then
// pull into a parking spot. ... It needs to immediately turn into that spot."
//
// The staging route ended at the graph node NEAREST the stall's turn-in point, and
// a stall sits somewhere along a lane up to ~98u long, so that node was as often
// PAST the stall as short of it: the car drove by, turned round at the node and came
// back (a hairpin whose heading lag drew as the car reversing). It now leaves the
// road ABREAST of the stall (LaneGraph.routeOff). Measured with arrivalProbe.ts,
// every staging arrival on five replays, overshoot = the car's centre got more than
// 2u past the stall's axis while in front of it, before coming back to park:
//
//                  overshoot                         double-back      tail-first
//                  before            after           before  after    before  after
//   busy_day        3/11  (6.7u)     0/11             4/11    1/11     0/11    0/11
//   fresh0922 @8x  25/70  (43.5u)    0/70            18/70    9/70     3/70    0/70
//   fresh0922 @3x  25/72  (43.4u)    0/72            18/72    9/72     3/72    0/72
//   live0922       39/114 (44.6u)    0/113           32/114   1/113   10/114   0/113
//   live0922rec    10/32  (43.5u)    0/33             7/32    0/33     4/32    0/33
//
// before = origin/main 177253f; (n) the worst overshoot. Double-back = the path's
// direction of travel turns > 135° within 14u; tail-first = the body drawn moving
// backwards while on its arrival rail (the hairpin's heading lag). The arrival
// count moves by one on two captures because departure timing moves with it.
// (The worst were the temp block, TW/TE: its aisle is one 98u lane between the two
// collectors, so a car bound for a mid-column stall drove the length of it and back.)
//
// Not counted as overshoot, because no head-in route avoids it: S3's first stall
// (x 212) sits right beside the gate, nose south, so a car entering northbound
// through the gate has to loop round on the collector to come at it from the north
// (all 9 double-backs left on fresh0922, and the 1 on busy_day and live0922).
// ============================================================================
import { describe, expect, it } from "vitest";
import { probeArrivals, summarize, OVERSHOOT_TOL } from "./__fixtures__/arrivalProbe";
import { buildDepotLanes } from "./motion/LaneGraph";
import type { Pt } from "./motion/PathTracker";
import { APPROACH_BACK_U, parkedHeading } from "./TwinMotionDriver";
import { GAP_LANES, TEMP_LANE_X, WEST_AISLE_X, SOUTH_LANE_Y, NORTH_LANE_Y, generateStallsV2 } from "@/lib/sitePlan";

const RUNS = [
  ["busyday", "busyday", {}, 10],
  ["fresh0922 @8x", "fresh0922", { maxWallMs: 420_000 }, 60],
  ["live0922rec", "live0922rec", { maxWallMs: 600_000 }, 25],
] as const;

describe("a car bound for a staging stall turns straight into it (replayed motion)", () => {
  for (const [name, fixture, opts, minArrivals] of RUNS) {
    it(`${name}: no arrival drives past its stall and comes back`, () => {
      const r = probeArrivals(fixture, opts);
      console.log(summarize(name, r));
      expect(r.arrivals.length).toBeGreaterThanOrEqual(minArrivals); // the replay really parked cars
      const over = r.arrivals.filter((a) => a.overshootU > OVERSHOOT_TOL);
      expect(over.map((a) => `${a.zone} (${a.stall.x},${a.stall.y}) +${a.overshootU.toFixed(1)}u`)).toEqual([]);
      // a rail is only ever driven forward: no car is drawn moving tail-first into its stall
      expect(r.arrivals.filter((a) => a.tailFirstSteps > 0).map((a) => `${a.zone} @${JSON.stringify(a.tailFirstAt)}`)).toEqual([]);
    }, 180_000);
  }
});

describe("LaneGraph.routeOff — leave the road abreast of the turn-in", () => {
  const g = buildDepotLanes();
  const NORTH = -Math.PI / 2, SOUTH = Math.PI / 2;
  // the south collector's eastbound drive line and the north collector's westbound one:
  // a divided road's streams sit at their own offsets (LaneGraph.DIVIDED_SPAN)
  const SOUTH_EB = SOUTH_LANE_Y + g.offsetAt({ x: 210, y: SOUTH_LANE_Y }, 0);
  const NORTH_WB = NORTH_LANE_Y - g.offsetAt({ x: 60, y: NORTH_LANE_Y }, Math.PI);

  it("a TW stall reached from the south collector is turned into on the way up the aisle, not driven past", () => {
    // TW column, x 233.5, faces WEST (its aisle is east of it); turn-in 9u back from the nose
    const to = { x: 242.5, y: 119.65 };
    const r = g.routeOff({ x: 200, y: SOUTH_EB }, 0, to, Math.PI)!;
    expect(r).not.toBeNull();
    expect(r[r.length - 1]).toEqual(to);
    // nothing on the way gets north of the turn-in (the old route went on to Tn, y 74)
    expect(Math.min(...r.map((p) => p.y))).toBeGreaterThan(to.y - 1);
    // the last road point is abreast of it, on a lane line of the temp aisle
    const exit = r[r.length - 2];
    expect(exit.y).toBeCloseTo(to.y, 5);
    expect(Math.abs(Math.abs(exit.x - TEMP_LANE_X) - g.rightOffset)).toBeLessThan(1e-6);
  });

  it("a W stall reached down the west avenue turns in where it stands, short of the SW corner", () => {
    const to = { x: 24.5, y: 120 }; // W column faces west, aisle x 30
    const r = g.routeOff({ x: 60, y: NORTH_WB }, Math.PI, to, Math.PI)!;
    expect(Math.max(...r.map((p) => p.y))).toBeLessThanOrEqual(to.y + 1e-6);
    const exit = r[r.length - 2];
    expect(exit).toEqual({ x: WEST_AISLE_X - g.offsetOf("NW>SW"), y: to.y }); // the southbound lane line
  });

  it("a south-row stall is not taken sideways off the gate spur that runs beside it", () => {
    // S2's last stall (x 187.9) faces SOUTH; the ingress spur passes 12u east of it
    const to = { x: 187.9, y: 188 };
    const r = g.routeOff({ x: 217, y: 213 }, undefined, to, SOUTH)!;
    const exit = r[r.length - 2];
    expect(exit.x).toBeCloseTo(to.x, 5);            // abreast of the stall …
    expect(exit.y).toBeLessThan(SOUTH_LANE_Y);       // … on the collector, coming in from the north
  });

  it("leaves the lane the car is on when the point is abreast of it, not the next one past the junction", () => {
    // wash bay 1's forecourt point (x 168), from the eastbound north collector at x 128:
    // the joined lane (Ng1 -> Ng2) runs to x 173.5. Costing the next lane from Ng2 as if
    // the car were already there made it the cheaper one: the car ran on to x 173.5 and
    // turned 110 deg back into the bay
    const to = { x: 168, y: 62 };
    const r = g.routeOff({ x: 128, y: NORTH_LANE_Y + g.offsetAt({ x: 128, y: NORTH_LANE_Y }, 0) }, 0, to, NORTH)!;
    expect(r[r.length - 1]).toEqual(to);
    expect(Math.max(...r.map((p) => p.x))).toBeLessThanOrEqual(to.x + 1e-6);
  });

  it("returns null when no lane runs abreast of the point", () => {
    expect(g.routeOff({ x: 200, y: SOUTH_EB }, 0, { x: 150, y: 120 }, NORTH)).toBeNull(); // the middle of a canopy
  });

  // A CAR LEAVES A CHARGING LANE ONLY AT ITS NORTH END (2026-12-03). With the gap lanes driven on their own line, the
  // west one (x 44.5) came within reach of the west column's turn-ins (x 24.5): replayed on live0922, 31 arrivals rode
  // it north and turned left off it mid-block, across the strip, both streams of the west avenue and two light poles.
  // Every staging stall's turn-in, from the gate queue and from two charger cars backing onto their lanes.
  it("no staging route leaves a charging lane between its ends, or turns off across its north junction", () => {
    const gapXs = Object.values(GAP_LANES);
    const starts: [Pt, number | undefined][] = [
      [{ x: 217, y: 213 }, undefined], [{ x: 239, y: 213 }, undefined],
      [{ x: GAP_LANES.westOfA, y: 150 }, NORTH], [{ x: GAP_LANES.AB, y: 140 }, NORTH],
    ];
    const staging = generateStallsV2().filter((s) => s.type === "staging");
    expect(staging.length).toBe(113);
    const bad: string[] = [];
    let routed = 0;
    for (const s of staging) {
      const facing = parkedHeading("staging", s.position.angle, s.position.x, s.position.y);
      const to = { x: s.position.x - Math.cos(facing) * APPROACH_BACK_U, y: s.position.y - Math.sin(facing) * APPROACH_BACK_U };
      for (const [from, hd] of starts) {
        const r = g.routeOff(from, hd, to, facing);
        if (!r) continue;
        routed++;
        for (let i = 0; i < r.length - 1; i++) {
          const p = r[i], q = r[i + 1];
          for (const x of gapXs) {
            const between = p.y > NORTH_LANE_Y + 6 && p.y < SOUTH_LANE_Y - 6;
            if (Math.abs(p.x - x) < 1e-6 && between && Math.abs(q.x - x) > 1e-6) {
              bad.push(`${s.id} from (${from.x},${from.y}): leaves the lane at x ${x} at y ${p.y.toFixed(1)}`);
            }
          }
        }
        const exit = r[r.length - 2];
        for (const x of gapXs) {
          if (Math.abs(exit.x - x) > 1e-6 || Math.abs(exit.y - NORTH_LANE_Y) > 1e-6) continue;
          const off = Math.atan2(to.x - exit.x, exit.y - to.y); // 0: due north, the lane's own way
          if (Math.abs(off) > (50 * Math.PI) / 180) bad.push(`${s.id}: turns ${(off * 180 / Math.PI).toFixed(0)} deg off at x ${x}'s end`);
        }
      }
    }
    expect(routed).toBeGreaterThan(300);
    expect(bad).toEqual([]);
  });

  it("a mid-column W stall reached from the gate queue is turned into off the west avenue, as before the halls moved", () => {
    const avenueNorthbound = WEST_AISLE_X + g.offsetOf("SW>NW");
    const west = generateStallsV2().filter((s) => s.type === "staging" && s.position.x < WEST_AISLE_X
      && s.position.y > NORTH_LANE_Y + 12 && s.position.y < SOUTH_LANE_Y - 12);
    expect(west.length).toBeGreaterThanOrEqual(14);
    for (const s of west) {
      const to = { x: s.position.x + APPROACH_BACK_U, y: s.position.y }; // the W column parks facing west
      const r = g.routeOff({ x: 217, y: 213 }, undefined, to, Math.PI)!;
      expect(r, s.id).not.toBeNull();
      const exit = r[r.length - 2];
      expect(exit.x, s.id).toBeCloseTo(avenueNorthbound, 6);
      expect(exit.y, s.id).toBeCloseTo(to.y, 6);
    }
  });
});
