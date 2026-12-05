// The paint is DERIVED from the graph the cars drive; these pin the median the
// founder asked for (2026-10-06): the two streams of every divided road separated by
// a strip of road nothing drives on, broken where cars turn across it.
import { describe, expect, it } from "vitest";
import { buildDepotLanes, DIVIDED_SPAN } from "./LaneGraph";
import { paintLanes, LANE_PAINT_WIDTH } from "./lanePaint";
import { CAR_BODY_WIDTH } from "./traffic";
import { CANOPIES, GAP_LANES, NORTH_LANE_Y, SOUTH_LANE_Y, gapLaneX, generateStallsV2 } from "@/lib/sitePlan";
import { hallRect } from "@/lib/structurePlan";

const g = buildDepotLanes();
const paint = paintLanes(g);
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** distance from p to the segment a-b */
function toSeg(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) {
  const L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L2));
  return Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y));
}

describe("lane paint: the divided ring's median", () => {
  it("every divided road is two streams DIVIDED_SPAN apart, so opposing bodies pass a car's width apart", () => {
    let pairs = 0;
    for (const lane of g.lanes.values()) {
      if (!g.isDivided(lane.id)) continue;
      const back = `${lane.to}>${lane.from}`;
      expect(g.isDivided(back), back).toBe(true);
      expect(g.offsetOf(lane.id) + g.offsetOf(back)).toBeCloseTo(DIVIDED_SPAN, 9);
      pairs++;
    }
    // 7 south, 6 north, the two avenues, the stub north of NE. (8 south until the canopies were spread on 2026-12-03:
    // the lane between canopies A and B now starts at the exit's own junction, S_eg, so Sg1 and its stretch are gone.)
    expect(pairs / 2).toBe(16);
    expect(DIVIDED_SPAN - CAR_BODY_WIDTH).toBeGreaterThanOrEqual(4);
  });

  it("paints a median, not a centre stripe, on divided roads, and a stripe only on aisles", () => {
    for (const s of paint.stripes) {
      // an aisle's stripe runs on its centreline; no divided road has one
      const lane = [...g.lanes.values()].find((l) => dist(l.pts[0], s.pts[0]) < 1e-9 && dist(l.pts[1], s.pts[1]) < 1e-9)!;
      expect(g.isDivided(lane.id), lane.id).toBe(false);
    }
    // 12 of the 16 stretches. A median stops 8u short of a junction cars turn across (and of a corner) and needs 6u of
    // its own, so four stretches are all junction gap: the west gap lane's mouths and the ring's west corners, SW-Sg0
    // and NW-Ng0 (14.5u since the canopies were spread west on 2026-12-03; Sg0-S_eg was the 20u one before, and now
    // runs 55.5u with a median), S_in-Sg3 (20u), and the east avenue's stub between the N1 lane and the north
    // collector, N1e-NE (18.8u since the north collector was centred, 2026-11-18; it was 24u and had one).
    expect(paint.medians.length).toBe(12);
    for (const [a, b] of [["SW", "Sg0"], ["NW", "Ng0"]]) expect(dist(g.nodes.get(a)!, g.nodes.get(b)!)).toBeLessThan(2 * 8 + 6);
    const [n1e, ne] = [g.nodes.get("N1e")!, g.nodes.get("NE")!];
    expect(dist(n1e, ne)).toBeLessThan(2 * 8 + 6);
    for (const m of paint.medians) {
      for (const q of [...m.edges[0], ...m.edges[1]]) {
        const onStub = Math.abs(q.x - ne.x) < DIVIDED_SPAN && q.y > n1e.y && q.y < ne.y;
        expect(onStub, `a median on the N1e-NE stub at (${q.x}, ${q.y})`).toBe(false);
      }
    }
    for (const m of paint.medians) expect(m.width).toBeCloseTo(DIVIDED_SPAN - LANE_PAINT_WIDTH, 9);
  });

  it("no lane's paint, and no car on its drive line, reaches into a median", () => {
    for (const m of paint.medians) {
      const [a0, a1] = m.edges[0], [b0, b1] = m.edges[1];
      const mid = { x: (a0.x + b0.x + a1.x + b1.x) / 4, y: (a0.y + b0.y + a1.y + b1.y) / 4 };
      for (const l of paint.lanes) {
        const d = Math.min(...l.driveLine.slice(1).map((q, i) => toSeg(mid, l.driveLine[i], q)));
        // half a lane of paint, and half a car, from the median's middle at least
        expect(d, l.id).toBeGreaterThanOrEqual(Math.max(LANE_PAINT_WIDTH, CAR_BODY_WIDTH) / 2 + m.width / 2 - 1e-6);
      }
    }
  });

  it("stops short of every junction a car can turn across", () => {
    for (const m of paint.medians) {
      for (const e of m.edges) {
        for (const n of g.nodes.values()) {
          // every ring node is a junction or a corner on this depot
          for (const p of e) expect(dist(p, n), n.id).toBeGreaterThan(7);
        }
      }
    }
  });
});

describe("lane paint: every charging lane is painted as one", () => {
  // Since the canopies were spread (2026-12-03) the lane between A and B starts at the exit's own junction, S_eg. Its
  // paint was classed by the name of its first node (Sg<i>), so it lost its stop bar in the 2D plan and the 3D yard.
  it("paints a gap lane, one way, with a stop bar at its mouth, beside each canopy", () => {
    const gaps = paint.lanes.filter((l) => l.kind === "gap");
    expect(gaps.map((l) => l.driveLine[0].x - g.offsetOf(l.id)).sort((p, q) => p - q))
      .toEqual(Object.values(GAP_LANES).sort((p, q) => p - q).map((x) => expect.closeTo(x, 9)));
    for (const l of gaps) {
      expect(l.oneWay, l.id).toBe(true);
      expect(g.nodes.get(l.to)!.y, l.id).toBe(NORTH_LANE_Y); // northbound, collector to collector
      expect(g.nodes.get(l.from)!.y, l.id).toBe(SOUTH_LANE_Y);
      const [a, b] = l.driveLine;
      const bars = paint.stopBars.filter((s) => toSeg(s, a, b) < 1e-9 && dist(s, a) <= 2.5 + 1e-9);
      expect(bars, `${l.id}: its stop bar`).toHaveLength(1);
    }
    // the exit keeps its own bar at the same junction: one bar where the lane runs north, one where the exit runs south
    expect(g.lanes.has("S_eg>Ng1")).toBe(true);
    const exit = paint.lanes.find((l) => l.id === "S_eg>egress")!;
    expect(exit.kind).toBe("gate");
    expect(paint.stopBars.filter((s) => toSeg(s, exit.driveLine[0], exit.driveLine[1]) < 1e-9)).toHaveLength(1);
  });

  // A charger car rides its gap lane on the lane's own line (TwinMotionDriver.chargerTurnIn turns it in from there,
  // chargerBackOut backs it out onto it). Until 2026-12-03 the graph gave the gap lanes rightOffset like any one-way
  // lane, so the paint stood 3.2u east of the cars: off the centre of its gap, and 0.9u into hall A's west wall.
  it("paints each gap lane where its charger cars drive: on the centre of its gap, clear of the halls", () => {
    const gaps = paint.lanes.filter((l) => l.kind === "gap");
    const lineX = gaps.map((l) => l.driveLine[0].x);
    for (const l of gaps) expect(l.driveLine.every((p) => p.x === l.driveLine[0].x), l.id).toBe(true);
    expect([...lineX].sort((p, q) => p - q)).toEqual(Object.values(GAP_LANES).sort((p, q) => p - q));
    // every charger stall's car turns in from, and backs out onto, one of those lines
    const chargers = generateStallsV2().filter((s) => s.type === "dcfc" || s.type === "l2");
    expect(chargers.length).toBeGreaterThan(0);
    for (const s of chargers) expect(lineX, s.id).toContain(gapLaneX(s.position.x));
    // the painted band keeps 2u (0.96 m) from every hall's walls, and a car on its line keeps 3.5u
    for (const l of gaps) {
      const x = l.driveLine[0].x;
      for (const c of CANOPIES) {
        const h = hallRect(c);
        const gap = Math.max(h.x0 - (x + LANE_PAINT_WIDTH / 2), x - LANE_PAINT_WIDTH / 2 - h.x1);
        expect(gap, `${l.id} / hall ${c.id}`).toBeGreaterThanOrEqual(2);
        expect(Math.max(h.x0 - (x + CAR_BODY_WIDTH / 2), x - CAR_BODY_WIDTH / 2 - h.x1), `${l.id} car / hall ${c.id}`)
          .toBeGreaterThanOrEqual(3.5);
      }
    }
  });
});
