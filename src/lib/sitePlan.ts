/**
 * OTTOYARD SITE PLAN v2 — single source of truth for depot geometry.
 *
 * Logical 2D coordinates: x 0..300 (west→east), y 0..220 (north→south).
 * 3D world mapping via coordUtils.toWorld(): worldX = x-150, worldZ = 110-y.
 * 1 logical unit ≈ 1.57 ft (lot ≈ 470ft × 345ft).
 *
 * Flow (continuous, user-locked 2026-06-10):
 *  - Ingress (S-W gate) → west aisle N → NORTH COLLECTOR (two-way artery).
 *  - Charging: ride a flanking northbound lane up the canopy. Every charger
 *    stall, DCFC and L2, is ANGLED 60° to its lane, leaning the way the lane
 *    runs (north): turn in off the lane, drive in nose-first; back out into
 *    the lane, swing to face north, head N to the collector. The canopy gaps
 *    are TRAVEL LANES — never obstructed.
 *  - Service/wash sit directly ahead through the concrete FORECOURT throat;
 *    every bay is full pull-through: in the front, out the REAR into a 30ft
 *    clear maneuvering APRON (no parking abuts it), then left via the WEST
 *    LINK or right to the east aisle → parking or egress (S-E gate).
 *  - NW corner: secured BESS yard. Perimeter parking W/E/S under solar
 *    carports. 3 central canopies: 10 DCFC + 30 L2.
 */

import type { StallState } from '@/store/depotStore';
// RELATIVE, not '@/': scripts/exportSitePlan.mjs and buildLayoutSeed.mjs bundle this file with no alias resolver.
import { chargerBuildSpec } from './chargerBuild';

// ---- Flow constants (consumed by SimulationEngine / ArrivalGenerator) ----
// INGRESS is the EAST opening — deliberately co-located with the east-side
// temp/overflow staging block (TEMP_LANE_X ≈ 247) and OPPOSITE the west BESS/
// switchgear yard, so an arriving car has a short taxi to staging and departing
// bay cars route east (away from the fenced battery yard). EGRESS is the WEST
// opening. Both are single-sourced: the LaneGraph, spawns, staging-fill order,
// and the 2D labels all read these, so the two stay in lockstep.
export const INGRESS = { x: 200, y: 215 };  // EAST (right) — same side as temp staging
export const EGRESS = { x: 100, y: 215 };   // WEST (left)
export const QUEUE_Y = 184;
export const WEST_AISLE_X = 30;   // west avenue (two-way divided; drains to west EGRESS)
// East avenue centreline. Was 275, which put the NORTHBOUND lane body 0.90u INSIDE
// the E-column stalls; that was fixed by shifting the E column east and centring the
// road in its corridor at 272.25.
//
// THE "14.31u CORRIDOR" NOTE THAT USED TO LIVE HERE WAS STALE, and it was talking the
// reader out of the founder's spec. It derived the corridor from E.x0 = 284.5 — the
// value that same fix had already replaced with 286.5. Re-measured on the built seed,
// footprint face to footprint face: TE east 408.535 ft, E west 432.921 ft => 24.39 ft.
// Before this change it measured 23.60 ft, and the guard had been printing that number
// all along ("tightest overall NASH-STG-E008 at 23.6 ft"). The founder's 24 ft two-way
// spec was 0.40 ft away, not 2.8 ft away.
//
// FOUNDER'S CALL (2026-08-11): build the east avenue and the temp aisle to the
// real-world ~24 ft two-way / 90-degree-parking standard. Two columns move EAST to buy
// it — the perimeter fence does not move:
//     E  column x0  286.5 -> 287.5   (+1.00u = 1.57 ft)
//     TE column x0  260   -> 260.5   (+0.50u = 0.79 ft)
// Corridor 15.534u = 24.39 ft, centred here at 274, so BOTH flanks get 2.465u (3.87 ft)
// of shy space instead of the lopsided 1.91 / 5.05 ft this layout had. ZERO stalls are
// lost to the avenue; the cost is setback — the E column's gap to the fence goes
// 2.77 -> 1.21 ft, and the E carport narrows 13 -> 12.5u so its roof keeps 0.79 ft off
// the fence.
//
// WHAT "24 FT" MEANS HERE, stated plainly so the render cannot imply more: it is the
// CLEAR AISLE between the stall faces, which is the dimension the parking standard
// specifies. The PAINTED road is narrower: two 6.4u lanes (2 x rightOffset) whose
// drive lines are LaneGraph.DIVIDED_SPAN = 8u apart since the avenue was given a
// median (2026-10-06), so 14.4u = 22.61 ft of paint with a 1.6u (2.51 ft) median down
// its middle, inside 15.534u of clear aisle (0.57u of shy space each side).
//
// checkLayoutGeometry.mjs checks 7 and 9 and migration 0010 section 6.6 all assert
// clearance against these lanes, so this cannot regress.
export const EAST_AISLE_X = 274;  // east avenue (two-way divided; feeds from east INGRESS)
// North block, top to bottom: REAR APRON (full-width 30ft+ maneuvering zone
// behind the pull-through bays — no parking abuts it) → bay row → concrete
// FORECOURT pad in front of the doors (BAY_PADS.front) → NORTH COLLECTOR (two-way
// main artery) → the canopies. Collectors are two-way boulevards; aisles are one-way.
export const REAR_LANE_Y = 16;    // centerline of the rear apron (y 6..26)
// The line a bay-bound car stands on, facing north on its bay's own drive line, before it drives through the door
// (TwinMotionDriver.routeToStall's bay branch), and the line the power feeders' duct bank runs under (siteFeeders).
// Since the north collector was centred (2026-11-18) this line is 2u north of the collector's westbound drive line,
// under its paint; the concrete in front of the doors is BAY_PADS.front (y 56..60.8). It did not move, so no feeder,
// cable schedule or CAD length changed with the collector.
export const FORECOURT_Y = 62;
/**
 * How far a collector's PAINT runs from its centreline (plan units). Its two 6.4u lanes have their drive lines
 * LaneGraph.DIVIDED_SPAN = 8u apart, and the stream beside the canopies drives LaneGraph.rightOffset = 3.2u off the
 * centreline while the other drives 8 - 3.2 = 4.8u off it (buildDepotLanes); each lane's paint runs half a lane
 * (3.2u) past its drive line. So the paint reaches 6.4u toward the canopies and 8.0u away from them, 14.4u in all
 * with the 1.6u median. sitePlan.collectors.test.ts holds these to LaneGraph's own lanes.
 */
export const COLLECTOR_PAINT = { canopySide: 6.4, farSide: 8.0 } as const;
/**
 * THE TWO COLLECTORS ARE CENTRED (Chase, 2026-11-18): "The driving lanes between the end of the charging stall
 * column and the service and wash bays, and the driving lanes between the ingress/egress side of the site and that
 * sides end of the charging stall columns are not centered, and are rather very close to the ends of the charging
 * stall columns. That needs to be centered and equidistant."
 *
 * Each collector's paint (COLLECTOR_PAINT) now stands as far from one side of its gap as from the other:
 *   - NORTH, between the bays' front doors (y 56) and the canopies' north end (y 80): paint y 60.8..75.2, 4.8u
 *     (2.3 m) from each. At 74 it was y 66.0..80.4: 10u from the doors and 0.4u INTO the canopies' end.
 *   - SOUTH, between the canopies' south end (y 164) and the south rows' carports (y 191): paint y 170.3..184.7, 6.3u
 *     (3.0 m) from each. At 172 it was y 165.6..180.0: 1.6u from the canopies and 11u from the carports.
 * The paint is not centred on the centreline (6.4u one way, 8.0u the other), so neither centreline is the middle of
 * its gap: the north one is 0.8u south of it, the south one 0.8u north. sitePlan.collectors.test.ts holds both to
 * their gaps; moving a canopy, a building or a south row moves the gap. Moving a collector moves every route: re-measure
 * every replay and the motion audit (AGENTS.md, "Verify before you PR").
 */
export const NORTH_LANE_Y = 68.8; // main collector
export const SOUTH_LANE_Y = 176.7; // south collector (two-way)
// N1 APPROACH — the east-west lane serving the open NE overflow row.
//
// It had no lane of its own. routeToStall()'s `inTemp` predicate swallowed the N1
// row along with the TW/TE block and sent N1 traffic up TEMP_LANE_X to y=36 —
// straight THROUGH N1 stall 5, whose footprint spans render x 246.16..251.84 with
// the aisle centreline at x=247. So the one route into that row drove over a parked
// car. Splitting the predicate needs a lane to route onto; this is it.
//
// y=50 is the only band that fits. Measured in database feet against the built seed:
// the N1 stall faces sit at relative_y 257.88 and this lane's body reaches 253.23
// (4.65 ft of shy space), while the forecourt band's north edge is 234.38 and this
// lane's body starts at 236.58 (2.19 ft). Both are pavement-to-pavement gaps on the
// same concrete apron, so paint them as ONE mat, not as two separate roads.
export const N1_LANE_Y = 50;      // NE overflow approach (y 44.7..55.3)

// ---- Zone rectangles (logical coords; w/h in logical units) ----
export const LOT = { x: 6, y: 6, w: 288, h: 200 };

/** Feet per plan unit: 1u = 0.4785 m. The same yardstick scripts/buildLayoutSeed.mjs
 *  writes the database with (its UNIT_FT), stated here so the renderer can read
 *  database positions back instead of trusting a stall's CODE to say where it is. */
export const UNIT_FT = 0.4785 / 0.3048;
/** public.stalls relative_x / relative_y (feet; y NORTH-positive, origin at the lot's
 *  SW corner) -> plan units (y SOUTH-positive). The exact inverse of
 *  buildLayoutSeed's toX / toY. */
export function planFromDbFeet(xFt: number, yFt: number): { x: number; y: number } {
  return { x: LOT.x + xFt / UNIT_FT, y: LOT.y + LOT.h - yFt / UNIT_FT };
}
// THE ELECTRICAL GROUND (founder, 2026-11-11: "Utilize all the area within red ... No vehicles travel there"): the
// fenced north-west corner out to the building's west wall, and the strip behind the office between the north fence
// and the office's rear wall. No lane runs in either: the rear apron starts at the first service bay (x 120) and
// drains east only.
// Its south fence is at y 44, two units NORTH of where it stood: a car turning round at the west avenue's north end
// (x 34, y 51) swings a corner to y 45.7 in the busyday capture, 1.1 m inside the old fence line at y 48, which no
// test saw because the yard was not a solid. West, north and east the yard grew to the founder's red line.
export const BESS_YARD = { x: 10, y: 10, w: 56, h: 34 };   // batteries, power conversion, TX-AUX, primary switchgear
/** The transformer yard behind the office (the office is x 70..110, its rear wall y 26). */
export const TX_YARD = { x: 68, y: 8, w: 41, h: 16.5 };
/** A 2,500 kVA pad-mounted unit's footprint in plan units (about 2.3 m x 2.1 m: ASSUMPTION, otto-q-core R-22). */
export const TX_PAD = { w: 4.8, d: 4.4, h: 4.2 };
/** Six charger transformers in one row, west to east, fronts facing south with 4 m of working room to the wall.
 *  The codes are otto-q-core's power nodes (ottoq_power_nodes, 0810): one per canopy column of five posts. */
export const TX_ROW_Y = 14;
export const TX_PITCH = 6.8;                                 // 0.96 m between neighbours
export const CHARGER_TRANSFORMERS = (['TX-A1', 'TX-A2', 'TX-B1', 'TX-B2', 'TX-C1', 'TX-C2'] as const)
  .map((code, i) => ({ code, x: 71.4 + i * TX_PITCH, y: TX_ROW_Y }));
/** TX-AUX (battery, building, solar) stands in the battery yard's equipment column; the primary switchgear lines the
 *  yard's north fence. Both in plan units, centre points. */
export const AUX_TRANSFORMER = { code: 'TX-AUX', x: BESS_YARD.x + 6.5, y: BESS_YARD.y + BESS_YARD.h / 2 - 7 };
export const MV_SWITCHGEAR = { code: 'MV-SWGR', x: BESS_YARD.x + BESS_YARD.w / 2 + 4, y: BESS_YARD.y + 4.2, w: 16, d: 3.2, h: 4.6 };
export const BUILDING = { x: 70, y: 26, w: 80, h: 30 };   // office (west) + 2 service bays (east)
/** THE DEPOT'S ONE COMPRESSED-AIR PLANT (Chase, 2026-11-16): a room in the ops building's office block, at its south-east
 *  corner against service bay 1's wall, holding a rotary screw compressor, a dryer and a receiver (ASSUMPTION: the room's
 *  size). Its main feeds the clean arms' air knives on the 3 canopies, the wash machines' service couplings and the service
 *  bays' outlets (siteAir.ts). The charge arms take no air: their heads are electric. Inside the building, so the yard does
 *  not draw it. Plan units, a rectangle. */
export const AIR_PLANT = { x: 103, y: 47, w: 7.4, h: 8.4 } as const;
export const WASH = { x: 160, y: 26, w: 52, h: 30 };      // 3 pull-through bays
/**
 * THE CONCRETE PADS AT THE BAYS (Chase, 2026-11-18: "Concrete colored pads in front and behind bays on the ground
 * isn't even compared to the building lengths."). One pad runs along the bay row's front (south) doors and one along
 * its rear (north) doors, and each is exactly as long as the row of buildings: from the operations building's west
 * wall to the wash hall's east wall. Both renderers drew them from typed numbers: the front pad over plan x 80..236,
 * so it began 10u inside the office's west wall and ran 24u past the wash hall, and the rear pad over x 6..264, from
 * the west fence to 52u past the hall.
 *   - FRONT: from the doors' face to the north collector's paint, so the concrete meets the road and no lane is
 *     painted on it.
 *   - REAR: the rear apron, from the lot's north edge to the doors' face.
 * Plan units, axis-aligned. The 3D ground (SiteDetails) and the 2D plan (DepotSVG) both draw these.
 */
export const BAY_PADS = (() => {
  const x0 = Math.min(BUILDING.x, WASH.x), x1 = Math.max(BUILDING.x + BUILDING.w, WASH.x + WASH.w);
  const front = BUILDING.y + BUILDING.h, rear = BUILDING.y; // both buildings share their front and rear faces
  return {
    front: { x0, x1, y0: front, y1: NORTH_LANE_Y - COLLECTOR_PAINT.farSide },
    rear: { x0, x1, y0: LOT.y, y1: rear },
  };
})();
export const GATE_W = 14;

/** The south fence line, as plan-x spans: the lot's frontage with BOTH gate openings
 *  left open, whichever side each gate is on (sitePlan.fence.test.ts). */
export function southFenceSpans(): [number, number][] {
  const [w, e] = [INGRESS.x, EGRESS.x].sort((a, b) => a - b);
  return [
    [LOT.x, w - GATE_W / 2],
    [w + GATE_W / 2, e - GATE_W / 2],
    [e + GATE_W / 2, LOT.x + LOT.w],
  ];
}

export interface CanopyDef {
  id: 'A' | 'B' | 'C';
  cx: number;        // center x
  x: number; w: number;
  y: number; h: number;
  kind: 'dcfc' | 'l2';
}

/**
 * THE CANOPIES ARE SPREAD WEST (Chase, 2026-12-03): "the charging columns are too close together. The far 'left'
 * charging enclosure needs to be shifted further left into the open space. and then the middle column/structure can then
 * move over as well. Probably need to at least double the space in between them, and then make sure the lines on the
 * ground are correct."
 *
 * Canopy A moved 35.5u west and canopy B 17.5u west; canopy C did not move (the temp block's TW column stands 15.8u east
 * of its roof). The halls' walls (structurePlan.hallRect, 2.5u outside each roof edge) now stand 30.0u (14.4 m) apart
 * between A and B and 29.5u (14.1 m) between B and C, where they stood 12.0u (5.7 m) apart: 2.5 times the space.
 *
 * WHY 2.5 TIMES AND NOT EXACTLY 2: the exit gate. Its spur meets the south collector at EGRESS.x (100), and a car leaving
 * by it from the east turns left across the eastbound stream there. Spread to exactly twice, the lane between A and B sat
 * 8.5u east of that junction, and a car waiting to turn into the lane from the eastbound stream and a car waiting to turn
 * into the exit from the westbound stream would each stand in the other's way (RailFlow assumes the nearest junction a
 * route does not cross is more than 20u away, NODE_MATCH). So that lane is centred ON the exit: one crossing, where the
 * lane runs north and the exit south (LaneGraph.buildDepotLanes). Every lane between two canopies stays centred in its
 * gap, as Chase asked of the collectors (NORTH_LANE_Y), and with C fixed that centre on x 100 sets the spread.
 * sitePlan.canopies.test.ts holds all of this.
 */
export const CANOPIES: CanopyDef[] = [
  { id: 'A', cx: 67.5, x: 52.5, w: 30, y: 80, h: 84, kind: 'dcfc' },
  { id: 'B', cx: 132.5, x: 117.5, w: 30, y: 80, h: 84, kind: 'l2' },
  { id: 'C', cx: 197, x: 182, w: 30, y: 80, h: 84, kind: 'l2' },
];

// Pull-out travel lanes flanking each canopy (gas-pump flow: chargers feed
// out both sides into these, then north to the collector). NO landscaping or
// obstructions live in these lanes.
//
// DERIVED FROM THE CANOPIES (2026-12-03), so a canopy that moves takes its lanes with it: the two outer lanes 8u outside
// the outer roof edges, as they always stood, and each lane between two canopies on the middle of its gap. The lane
// between A and B is on the exit gate's line (x 100, CANOPIES).
export const GAP_LANES = (() => {
  const [a, b, c] = CANOPIES;
  return {
    westOfA: a.x - 8,
    AB: (a.x + a.w + b.x) / 2,
    BC: (b.x + b.w + c.x) / 2,
    eastOfC: c.x + c.w + 8,
  };
})();
const GAP_LANE_XS = [GAP_LANES.westOfA, GAP_LANES.AB, GAP_LANES.BC, GAP_LANES.eastOfC];
/**
 * The pull-out lane a charging stall feeds into: the lane on its side of its canopy's spine (a west column's lane is
 * west of its canopy). It was the NEAREST lane, which was the same answer while every lane stood 8-8.5u off a roof edge.
 * Since the canopies were spread (2026-12-03) an inner lane stands 17.5u off its roof edges and an outer one 8u, so canopy
 * A's east column (x 74.5) stood 25.5u from its own lane and 30u from the other: 2.25u of a car's travel from the wrong
 * answer. The spine cannot be crossed by a stall or by a car docking at one.
 */
export function gapLaneX(stallX: number): number {
  const i = CANOPIES.reduce((b, c, k) => (Math.abs(c.cx - stallX) < Math.abs(CANOPIES[b].cx - stallX) ? k : b), 0);
  return GAP_LANE_XS[stallX < CANOPIES[i].cx ? i : i + 1];
}

/** THE ARRIVAL INSPECTION ARCH (docs/ROBOT-VISION.md section 3; built 2026-12-01). A drive-through arch over the inbound
 *  lane, inside the gate, that photographs every arriving car's body all round, and with 2 units flush in the road its
 *  underbody and its tires. It stands where every recorded car drives straight: between y 190 and 196 their bodies swept
 *  x 201.1 to 205.2 on four captures, on the lane's drive line at x 203.2. Plan units (1u = 0.4785 m):
 *    - `clear`: between the legs' inner faces, 8.0u = 3.83 m, about 0.9 m clear each side of the swept body;
 *    - `leg` x `depth`: each leg's footprint, 1.0 x 1.7u = 0.48 x 0.81 m (the depth is along the lane);
 *    - `head`: its clear height over the deck, 6.7u = 3.21 m; the tallest fleet vehicle is 2.04 m to its roof lidar;
 *    - `top`: the top of its beam over the deck, 8.0u = 3.83 m;
 *    - `plate`: the underbody and tire units' length along the lane, flush in the road, 4.2u = 2.0 m.
 *  ASSUMPTION: class sizes; no current maker's sheet was found (docs/ROBOT-VISION.md section 3). */
export const ARRIVAL_ARCH = { cx: 203.2, cy: 194, clear: 8.0, leg: 1.0, depth: 1.7, head: 6.7, top: 8.0, plate: 4.2 } as const;

/** THE ARRIVAL ARCH'S CAMERAS AND ROAD UNITS: the one layout ArrivalArch.tsx draws and arrivalArchCoverage.ts checks
 *  against every fleet vehicle. Plan units over the deck, or across the lane from the arch's middle:
 *    - `sideU`: the heights of the 4 camera windows on each leg's inner face, looking across the lane;
 *    - `roofXU`: the 3 camera windows under the beam, looking down;
 *    - `slotInsetU`: how far the underbody unit's camera slot stops short of each leg's inner face;
 *    - `tireDxU`, `tireWU`: each tire plate's middle and width, at the wheel tracks.
 *  ASSUMPTION: each camera has the field of the clean arm pod's camera class with its 2.8 mm lens, about 92 x 66
 *  degrees (cad/SOURCES.md). No arch maker's sheet was found. */
export const ARRIVAL_ARCH_UNITS = {
  sideU: [1.2, 2.6, 4.0, 5.4], roofXU: [-2.4, 0, 2.4], slotInsetU: 0.7, tireDxU: 1.7, tireWU: 1.5,
  hFovDeg: 92, vFovDeg: 66,
} as const;

/** THE ARRIVAL ARCH'S PEDESTAL (2026-12-01): the cabinet that holds the arch's computer, its network switch, and the
 *  transformer and panel its supply comes through (siteArch.ts measures the feed and the network to it). It stands just
 *  south of the west leg, toward the gate, no further into the lane than the leg, where the cars drive straight in. The
 *  drive-through inspection class has one (its sheet's "Pedestal Optional", siteArch.ts). Plan units, from the west leg's
 *  south face; `h` over the deck. ASSUMPTION: a class size, 0.48 x 0.60 x 1.58 m. */
export const ARRIVAL_ARCH_PEDESTAL = { gapU: 0.2, alongU: 1.25, h: 3.3 } as const;

/** The section of a gate arch, in plan units (ARRIVAL_ARCH's fields), wherever it stands, and which leg its pedestal
 *  stands south of (the west one unless it says so). */
export interface GateArchGeom {
  cx: number; cy: number; clear: number; leg: number; depth: number; head: number; top: number; plate: number;
  pedestal?: 'west' | 'east';
}

/** The pedestal's footprint on the plan: its leg's width across the lane, `alongU` along it, `gapU` south of it. */
export function gateArchPedestal(a: GateArchGeom): { x0: number; x1: number; y0: number; y1: number; h: number } {
  const p = ARRIVAL_ARCH_PEDESTAL;
  const y0 = a.cy + a.depth / 2 + p.gapU;
  const x0 = a.pedestal === 'east' ? a.cx + a.clear / 2 : a.cx - a.clear / 2 - a.leg;
  return { x0, x1: x0 + a.leg, y0, y1: y0 + p.alongU, h: p.h };
}

/** The arrival arch's pedestal. */
export function arrivalArchPedestal(): { x0: number; x1: number; y0: number; y1: number; h: number } {
  return gateArchPedestal(ARRIVAL_ARCH);
}

/** THE EXIT INSPECTION ARCH (Chase, 2026-12-03: "arches at the entrance and exit of the depot that confirm arrival and
 *  departure"; built 2026-12-04, BUILD_QUEUE item D in otto-q-core). The same machine as the arrival arch, over the
 *  outbound lane inside the west gate (EGRESS). It confirms which car is leaving and reads it as it goes, so OTTO-Q can
 *  close the visit's custody record (otto-q-core migration 0855: ottoq_record_gate_pass, ottoq_visit_custody). It confirms
 *  and never decides (CLAUDE.md rule 9): a car that reaches it with work open raises an alert, and nothing here holds it.
 *  It stands where every recorded departing car drives straight: on both recorded runs (fresh0922 and busyday), every
 *  moving car between y 198 and 204 had its centre at x 96.80, heading due south, and the cars on that line stay straight
 *  from y 190 to 206 (measured 2026-12-04). Its section is the arrival arch's, so the camera coverage checked there on
 *  every fleet vehicle holds here (sitePlan.gateArches.test.ts holds the two sections equal). Cars go through it south,
 *  so its tire plates lie south of it, the way the car goes on. Its pedestal stands south of the EAST leg: past the arch
 *  the departing cars turn east for the gate, and the rear of a turning car comes within 0.48 m of a pedestal south of
 *  the west leg, under the 0.5 m every structure keeps; south of the east leg every recorded car keeps 0.96 m, as from
 *  the legs (exitArch.replay.test.ts, measured 2026-12-04). ASSUMPTION: as the arrival arch's. */
export const EXIT_ARCH = { cx: 96.8, cy: 201, clear: 8.0, leg: 1.0, depth: 1.7, head: 6.7, top: 8.0, plate: 4.2, pedestal: 'east' } as const;

/** The exit arch's pedestal: south of its east leg, toward the gate, clear of the cars that turn east past the arch. */
export function exitArchPedestal(): { x0: number; x1: number; y0: number; y1: number; h: number } {
  return gateArchPedestal(EXIT_ARCH);
}

/** Which way the cars go through each gate arch: north into the depot, south out of it. */
export const GATE_ARCH_TRAVEL = { arrival: 'north', exit: 'south' } as const;

/** THE CANOPY PLANT (2026-11-16): what a fast-charger canopy's 10 OTTO-CLEAN ARMs take from the site that is not the
 *  depot's compressed air (siteAir.ts). It stands at grade under the canopy's south end, either side of its last spine
 *  column, past every car, charger and rail bed (siteCanopy.test.ts holds it clear of them, and the structure set drives
 *  the recorded cars against it):
 *    - the canopy's board, west of the column, its front to the north: the arms' supplies, the vacuum producer's and the
 *      canopy's network switch (ASSUMPTION: a free-standing board, 1.2 x 0.5 x 2.0 m);
 *    - the vacuum producer, east of the column, with its separator, filter and dirt bin in one acoustic enclosure
 *      (ASSUMPTION: 2.2 x 1.3 x 1.9 m, a class size for about 3 kW per working arm in the 30 kPa class: clean_arm.py).
 *  Offsets from the canopy's spine (x) and from its south end (y, so negative), and heights, in plan units. The board's
 *  feed, its network and the runs to each arm are measured in siteCanopy.ts. */
export const CANOPY_PLANT = {
  board: { x0: -3.9, x1: -1.4, y0: -3.9, y1: -2.85, h: 4.2 },
  vacuum: { x0: 1.4, x1: 6.0, y0: -5.5, y1: -2.85, h: 4.0 },
} as const;

export interface PlantBox { x0: number; x1: number; y0: number; y1: number; h: number }
export interface CanopyPlant { canopy: CanopyDef['id']; cx: number; board: PlantBox; vacuum: PlantBox }

/** One canopy's plant, where CANOPY_PLANT stands it. Plan units. */
export function plantOf(c: CanopyDef): CanopyPlant {
  const south = c.y + c.h;
  const at = (b: PlantBox): PlantBox => ({ x0: c.cx + b.x0, x1: c.cx + b.x1, y0: south + b.y0, y1: south + b.y1, h: b.h });
  return { canopy: c.id, cx: c.cx, board: at(CANOPY_PLANT.board), vacuum: at(CANOPY_PLANT.vacuum) };
}

/** The plant of each canopy that has fast chargers in the build: the first `dcfcCanopies` canopies (an OTTO-CLEAN ARM
 *  hangs only over a fast charger). Plan units. */
export function canopyPlants(dcfcCanopies = chargerBuildSpec().dcfcCanopies): CanopyPlant[] {
  return CANOPIES.slice(0, dcfcCanopies).map(plantOf);
}

// Perimeter parking runs (solar carports above each; temp/overflow runs are open-air)
export interface ParkRun {
  id: string;
  // first stall center + per-stall step
  x0: number; y0: number; dx: number; dy: number; n: number;
  angle: number; // parked car orientation (deg: 0=N, 90=E, 180=S, 270=W)
  carport?: { x: number; y: number; w: number; h: number };
}
// Central access aisle of the temporary/overflow staging block (retail-style
// double-loaded: facing stall columns pull in off this aisle from both sides).
export const TEMP_LANE_X = 247;
// NOTE: no parking abuts the rear apron — bay-rear exits need clear
// maneuvering room before any stall. W/E columns stop short of the south
// rows so corner stalls never overlap.
export const PARK_RUNS: ParkRun[] = [
  { id: 'W',  x0: 15.5, y0: 58,  dx: 0,   dy: 5.7, n: 24, angle: 90,  carport: { x: 9,   y: 54,  w: 13, h: 141 } },
  // E column moved +1.0u east (see EAST_AISLE_X) to buy the 24 ft avenue. The carport
  // narrows 13 -> 12.5u at x=281 so its roof still clears the fence by 0.79 ft while
  // covering every stall centre. No stall is lost.
  { id: 'E',  x0: 287.5, y0: 46,  dx: 0,   dy: 5.7, n: 25, angle: 90,  carport: { x: 281, y: 42,  w: 12.5, h: 147 } },
  { id: 'S1', x0: 24,  y0: 197,  dx: 6.4, dy: 0,   n: 11, angle: 0,   carport: { x: 20,  y: 191, w: 72, h: 13 } },
  { id: 'S2', x0: 112, y0: 197,  dx: 6.9, dy: 0,   n: 12, angle: 0,   carport: { x: 108, y: 191, w: 84, h: 13 } },
  { id: 'S3', x0: 212, y0: 197,  dx: 6.4, dy: 0,   n: 10, angle: 0,   carport: { x: 208, y: 191, w: 68, h: 13 } },
  // open-air overflow, NE zone: a short row south of the rear-apron buffer.
  // x0 228 -> 225 pulls the row WEST off the east avenue. Its last stall used to end
  // at relative_x 418.91, which is 9.2 ft INSIDE the avenue's southbound lane body
  // (409.71..416.31) — the avenue really runs from the rear apron down, so that row
  // end stood in live road. The guard never saw it: check 7's avenue rectangle stops
  // at the north collector, well SOUTH of this row. It now clears by 7.62 ft, and
  // check 9 extends the rectangle so the blind spot is closed.
  { id: 'N1', x0: 225, y0: 36,   dx: 6,   dy: 0,   n: 7,  angle: 0 },
  // …and the retail-style temp block: two facing columns off the central aisle.
  //
  // 13 -> 12 STALLS PER COLUMN. FOUNDER'S DECISION (2026-08-11), taken with the cost
  // stated: two spaces are given up to get parked cars out of the road. The 13th stalls
  // (NASH-STG-B013 / I013) had their CENTRES on the south collector's centreline and
  // overlapped its eastbound lane body by 6.42 ft — the guard's only FAIL on main.
  //
  // dy 7 -> 6.7 is the tightest pitch that still declares a full 10.00 ft stall width:
  // buildLayoutSeed caps the along-run dimension at (pitch - 0.5 ft), so the floor is
  // dy = 10.5 / 1.56988 = 6.6884u. At 6.7u the pitch is 10.518 ft and the declared
  // width is min(10, 10.018) = 10.00 ft — nothing is narrowed to buy the room.
  // y0 86 -> 86.15 re-centres the shortened column between the two collectors: it now
  // clears the north collector by 5.75 ft AND the south collector by 5.75 ft, where
  // before it was +5.52 north and -6.42 (overlapping) south.
  //
  // The two columns move symmetrically about TEMP_LANE_X (-0.5u west, +0.5u east), so
  // the aisle constant itself never moves and the aisle opens 22.82 -> 24.39 ft.
  { id: 'TW', x0: 233.5, y0: 86.15, dx: 0, dy: 6.7, n: 12, angle: 270 },
  { id: 'TE', x0: 260.5, y0: 86.15, dx: 0, dy: 6.7, n: 12, angle: 90 },
];

// ---- Painted pavement, derived from the parking ----------------------------
//
// The 2D and 3D renderers used to draw each drive aisle as a hand-typed rectangle:
// the temp aisle was `TEMP_LANE_X - 5, width 10` = 15.70 ft of tint over what is now
// 24.39 ft of real aisle, and the east avenue was a flat `width 12`. A number typed
// into a paint layer cannot track a column that moves, so the picture drifted from the
// plan — and the picture is what gets walked through.
//
// So the pavement is DERIVED from the stall faces it runs between.
//
/** Half the depth of a parked car's footprint, in render units.
 *  = (staging nominal depth 18 ft) / 2 / 1.56988 ft-per-unit = 5.7329 u.
 *  The counterpart is NOMINAL.staging.depth in scripts/buildLayoutSeed.mjs, which is
 *  what the database declares. They are bound by a test (sitePlan.aisles.test.ts) that
 *  reads the committed seed, so this cannot quietly disagree with the DB. */
export const STALL_HALF_DEPTH_U = 18 / 2 / 1.5698818897637796;

/**
 * A staging stall's painted outline, in render units, centred on the parked car: its two side
 * lines run `along` the car and stand `across` apart. The 3D view paints these lines
 * (StagingZone) and the 2D plan draws the same outline (Stall), so the two cannot disagree.
 */
export const STAGING_STALL_PAINT = { along: 10.5, across: 5.8 } as const;

/**
 * The 2D plan's outline of a bay or a staging stall: its width (x) and height (y), centred on the
 * stall's position, which is the parked car's centre. A staging stall is STAGING_STALL_PAINT laid
 * along the car, east-west on a run at 90 or 270 degrees. The stall (Stall.tsx) and the
 * reservation ring (ReservationGlow.tsx) both draw this, so the ring traces the stall exactly.
 */
export function planStallBox(type: string, angle: number): { w: number; h: number } {
  if (type === 'staging') {
    return angle === 90 || angle === 270
      ? { w: STAGING_STALL_PAINT.along, h: STAGING_STALL_PAINT.across }
      : { w: STAGING_STALL_PAINT.across, h: STAGING_STALL_PAINT.along };
  }
  return type === 'wash' ? { w: 12, h: 14 } : { w: 8, h: 16 };
}

/** Clear pavement between two facing parking columns: the drive aisle, in render
 *  units. Both runs must be x-fixed columns (dx = 0) facing each other. */
export function clearAisleBetween(westRunId: string, eastRunId: string) {
  const w = PARK_RUNS.find((r) => r.id === westRunId);
  const e = PARK_RUNS.find((r) => r.id === eastRunId);
  if (!w || !e) throw new Error(`clearAisleBetween: unknown run ${westRunId}/${eastRunId}`);
  if (w.dx !== 0 || e.dx !== 0) throw new Error('clearAisleBetween: both runs must be x-fixed columns');
  const x0 = w.x0 + STALL_HALF_DEPTH_U;   // east face of the west column
  const x1 = e.x0 - STALL_HALF_DEPTH_U;   // west face of the east column
  return { x0, x1, width: x1 - x0, centre: (x0 + x1) / 2 };
}

/** The two aisles the founder specified to the ~24 ft two-way standard. */
export const TEMP_AISLE = clearAisleBetween('TW', 'TE');
export const EAST_AVENUE = clearAisleBetween('TE', 'E');

// Overhead site lighting (24/7 ops) — placed at zone edges + canopy end-caps.
//
// THE CLAIM ABOVE THIS LIST USED TO BE "NEVER in a travel lane". IT WAS FALSE, and
// nothing checked it: check 7 tests stalls against lanes, and nothing tested
// STRUCTURES against lanes. Measured on the built seed, FOUR of these poles (then
// 1.5 ft squares in the seed) stood inside a lane body a car actually drives:
//     {36,174}   inside the south collector westbound  (body y 45.05..51.65; pole 50.24..51.74)
//     {268,60}   inside the east avenue southbound     (body x 409.71..416.31; pole 411.31..412.81)
//     {268,120}  inside the east avenue southbound     (same body, same x)
//     {268,174}  inside the south collector westbound
// Every position below is now measured against the lane bodies, and check 9 in
// scripts/checkLayoutGeometry.mjs asserts it — so "never in a travel lane" is an
// enforced statement rather than a hopeful comment.
//
// AND "NOT IN A LANE BODY" WAS NOT "NO CAR DRIVES THROUGH IT" (2026-12-04). Each pole stands on
// a round concrete footing LIGHT_POLE_FOOTING_R (0.7u) in radius, and until then the footings
// were in no solid set, so no test drove a car against them. Replayed over the five recorded
// captures, cars passed through three, the west poles at x 38: LIGHT-01, 02 and 03 by 0.40u,
// 0.56u and 0.63u (0.19, 0.27, 0.30 m). A W stall's back-out reverses east to a cusp near
// (33.8, y - 6.8), and its tail corner reaches x 37.6..37.9, past the footing's west edge at
// 37.3. No car came within 3.4u of an end cap, but the end caps at y 165.3 stood inside their
// halls: footing in the south wall (y 165.6..166.0), pole under the roof the halls carry to
// y 166 (structurePlan.hallRect). The footings are now
// solids (structurePlan.lightPoleSolids), so the clearance replay and the motion audit drive
// every recorded car against them. Measured at the positions below, the least a car body
// keeps from any footing is 1.42u (0.68 m, LIGHT-08); with the largest model the yard draws
// (Lucid Gravity, 5.03 x 2.0 m) it is 1.13u (0.54 m, LIGHT-02).
//
// The count stays 11 and the ORDER is unchanged, because buildLayoutSeed names these
// by index (LIGHT-01..11). Re-ordering would silently re-point every DB row.
//
// The clearances quoted against a collector below were measured with the collectors at
// y 74 and y 172. No pole moved when both were centred (2026-11-18, NORTH_LANE_Y): the
// south collector moved away from every pole beside it, and the north one away from the
// poles south of it. Check 9 measures the current figures.
export const LIGHT_POLES: { x: number; y: number }[] = [
  // West edge: the strip between the west avenue's paint (x 37.2) and gap lane 0's (41.3).
  // 36 -> 38 cleared the west avenue's northbound body; 38 -> 40 (2026-12-04) clears the
  // back-out tails too. The y positions sit midway between canopy A's west-column charger
  // rows (88 + 14i), because a car turning off gap lane 0 into one swings its tail over the
  // gap lane's paint about two units south of its row. Least car-body gap, replayed: 2.36u,
  // 1.46u, 1.46u (1.13, 0.70, 0.70 m); the last two are the back-out tails.
  { x: 40, y: 57 }, { x: 40, y: 109.5 }, { x: 40, y: 153.5 },
  // East side: x=268 is INSIDE the east avenue. These three re-home onto the temp
  // block's own column end-caps, which is where they light the work anyway: the TW/TE
  // north caps (y=81.7) and the TE south cap (y=165). Measured on the seed with the
  // footing as the footprint (2026-12-04): the north caps' footings 0.89 ft from stall 1's
  // painted box and 10.5..10.8 ft from the nearest lane body, the south cap's 1.99 ft from
  // stall 12 and 8.95 ft from the south collector's. Least car-body gap, replayed: 1.75u,
  // 1.75u, 2.45u (0.84, 0.84, 1.17 m).
  { x: 233.5, y: 81.7 }, { x: 260.5, y: 81.7 }, { x: 260.5, y: 165 },
  // Canopy end-cap poles: one per canopy, on its centre spine (CANOPIES' cx, so they move
  // with their canopies: 2026-12-03) at the SOUTH cap, between the hall and the south
  // collector. 165.3 was between the canopy roof's old edge (y 164) and the collector, and
  // stood inside the hall once the halls closed it (2026-11-30). 165.3 -> 167.5 (2026-12-04):
  // the footing (166.8..168.2) is 0.8u (0.38 m) off the south wall's outer face and 2.1u
  // inside the collector's paint (y 170.3). Least car-body gap, replayed: A 3.30u, B 1.42u,
  // C 1.83u (1.58, 0.68, 0.87 m), from westbound cars turning south of the halls.
  ...CANOPIES.map((c) => ({ x: c.cx, y: 167.5 })),
  { x: 52, y: 9 }, { x: 218, y: 29 },
];

/** A light pole's concrete footing: a round pier this many plan units in radius (0.67 m across), its top 1.04u
 *  (0.50 m) above the deck. UtilityEquipment.buildLightPoles draws it, structurePlan.lightPoleSolids makes it a solid
 *  every car must clear, and buildLayoutSeed writes it as the pole's footprint. */
export const LIGHT_POLE_FOOTING_R = 0.7;

// ---- Stall generation (consumed by depotStore.generateStalls) ----

/** DCFC row pitch along the lane (plan units), both columns. */
export const DCFC_ROW_PITCH = 14;
/** L2 row pitch along the lane, both columns; the east column is half a pitch behind. */
export const L2_ROW_PITCH = 8.4;
/** The first (northernmost) west-column L2 row. */
export const L2_WEST_Y0 = 85.9;

/** The angle every charger stall makes with its gap lane, degrees. 60° is the
 *  standard one-way angled stall: the car turns 60° off the lane to park and
 *  swings 60° back to leave, and the stalls lean toward the way the lane runs, so
 *  nobody ever drives in against them. */
export const CHARGER_STALL_ANGLE = 60;

/**
 * The frame of a charger stall, in the plan (x east, y SOUTH): where the parked
 * car points and which way is sideways. `bearing` is the stall's declared compass
 * angle (position.angle): 60 on a canopy's west column, 300 on its east column.
 * `heading` is the plan heading (atan2(dy, dx), NORTH = -π/2) of the parked car.
 * `right` is the car's right-hand side. One home for this, so the stall, the car,
 * the charger beside it and the route in cannot disagree about which way it lies.
 */
export function chargerStallFrame(bearing: number): {
  heading: number; fwd: { x: number; y: number }; right: { x: number; y: number };
} {
  const heading = ((bearing - 90) * Math.PI) / 180;
  const fwd = { x: Math.cos(heading), y: Math.sin(heading) };
  return { heading, fwd, right: { x: -fwd.y, y: fwd.x } };
}

function chargingStalls(dcfcCount: number, l2Count: number): StallState[] {
  const stalls: StallState[] = [];
  // Cars at cx±7, and every charger stall is ANGLED: the car points 60° off its
  // gap lane, toward the canopy's spine and toward the north the lane runs to. The
  // angle is the compass bearing the parked car faces: 60 = north-east (west
  // column, fed from the lane to its west), 300 = north-west (east column).
  const west = CHARGER_STALL_ANGLE, east = 360 - CHARGER_STALL_ANGLE;
  const mk = (id: string, type: 'dcfc' | 'l2', x: number, y: number, angle: number): StallState => ({
    id, type, status: 'available', vehicleId: null,
    position: { x, y, angle },
  });

  // ── WHY ANGLED, AND WHY THE ROWS MOVED (founder's call, 2026-09-28) ──────────
  // Every charger stall was briefly PERPENDICULAR head-in (car at 90° to its lane).
  // It worked on paper and looked wrong on screen: "This looks horizontal
  // pull-in/parking which is not viable". It is now the diagonal layout a real
  // one-way charging aisle uses. A car rides its northbound gap lane, turns 60° in
  // at the stall's own axis and drives in nose-first; it leaves by backing out into
  // the lane and swinging 60° to face north. Both moves are one arc of the car's own
  // minimum radius (R = 11u), and each stall's approach and back-out trace the SAME
  // arc: the car meets the lane 15.6-15.9u south of its stall on the way in, and
  // stops there facing north on the way out.
  //
  // That arithmetic is what moved the rows. A stall's axis meets its lane
  // |dx|·tan30° = 9.2-9.5u south of the stall; a car turning in at R = 11 needs a
  // further 6.35u of straight lane before that; and a car arriving along the south
  // collector's westbound stream (y 168.8) needs ~5.8u to turn onto the lane at all.
  // Measured at the old rows, the southernmost L2 stalls' axes met their lane SOUTH
  // of the westbound stream (y 169.6) — no car could turn into them — and their
  // back-outs finished with the tail at y 181, past the collector. So each column is
  // re-pitched to end at y <= 144.7:
  //   DCFC  pitch 16 -> 14u (22.0 ft along the lane, 19.0 ft stall-to-stall square
  //         to the car): rows 88..144, both columns level;
  //   L2    west pitch 10.6 -> 8.4u from 85.9 (8 stalls, 85.9..144.7); east 11 ->
  //         8.4u from 90.1 (7 stalls, 90.1..140.5) — half a pitch behind the west
  //         column, so the two columns' noses interleave across the spine.
  // At 60° an 8.4u pitch is 7.27u (11.4 ft) square to the car: a 6.3 ft car with
  // 5.1 ft between it and its neighbour. Every stall keeps its x, its code and its
  // count; buildLayoutSeed writes these rows and migration 0561 moves the database
  // rows to them (the twin maps its stalls to these by position, and by column and
  // rank while the two disagree — TwinMotionDriver.setTwinStallMap).
  //
  // THE CHARGERS STAND ON THE CAR'S SOUTH FLANK, as they did before: the car's right
  // on the west column, its left on the east column (the flank the charge port is
  // on, depotPlacement.towardFor). The OTTO-CHARGE ARM's pedestal is abeam the car's
  // centre, PEDESTAL_OFFSET_PU from its centreline, square to the car — the arm's
  // own frame, rotated with the car. An L2 post stands beside the car's front
  // quarter on the same flank (cabinetEnvelope.L2_POST_*), clear of the spine.

  // ── WHICH CANOPY TAKES WHICH CHARGERS (chargerBuild.ts) ─────────────────────────
  // Fast chargers fill canopies from A, two columns of five each at the fast-charger
  // pitch: canopy A as built (DCFC-01..10), canopy B too in the 20-post build-out
  // (DCFC-11..20, the same rows and angles as canopy A), and canopy C as well in the
  // 30-post build (DCFC-21..30), which leaves no standard charger at all. Standard
  // chargers take the canopies left. A standard stall's number is its canopy SLOT,
  // canopy B's 01..15 and canopy C's 16..30, so a stall keeps its id whichever build is
  // drawn: in the 20-post build canopy C's are still L2-16..30, the same stalls as built.
  const fastCanopies = Math.max(1, Math.min(CANOPIES.length, Math.ceil(dcfcCount / 10)));
  let n = 0;
  for (const c of CANOPIES.slice(0, fastCanopies)) {
    for (const side of [-7, 7]) {
      for (let i = 0; i < 5 && n < dcfcCount; i++) {
        n++;
        stalls.push(mk(`DCFC-${String(n).padStart(2, '0')}`, 'dcfc', c.cx + side, 88 + i * DCFC_ROW_PITCH, side < 0 ? west : east));
      }
    }
  }

  // The canopies left — L2, west column 8 + east column 7.
  //
  // (History, still true of the depth: the west column's pitch went 10.3 -> 10.6 on
  // 2026-08-11 because a nose-to-tail L2 stall declared 15.67 ft against a 16.0 ft
  // design vehicle — shorter than the car. An angled stall's depth runs along the
  // car, not along the column, so the pitch no longer caps it; buildLayoutSeed
  // declares the nominal 20 ft and caps the WIDTH at the pitch square to the car.)
  let l2 = 0;
  for (let ci = fastCanopies; ci < CANOPIES.length; ci++) {
    const c = CANOPIES[ci];
    const slot0 = (ci - 1) * 15; // canopy B's slots are 01..15, canopy C's 16..30
    for (let i = 0; i < 8 && l2 < l2Count; i++) {
      l2++;
      stalls.push(mk(`L2-${String(slot0 + i + 1).padStart(2, '0')}`, 'l2', c.cx - 7, L2_WEST_Y0 + i * L2_ROW_PITCH, west));
    }
    for (let i = 0; i < 7 && l2 < l2Count; i++) {
      l2++;
      stalls.push(mk(`L2-${String(slot0 + 8 + i + 1).padStart(2, '0')}`, 'l2', c.cx + 7, L2_WEST_Y0 + L2_ROW_PITCH / 2 + i * L2_ROW_PITCH, east));
    }
  }
  return stalls;
}

/** What a canopy carries in the build being drawn: fast chargers or standard ones. */
export function canopyKind(c: CanopyDef): 'dcfc' | 'l2' {
  return CANOPIES.indexOf(c) < chargerBuildSpec().dcfcCanopies ? 'dcfc' : 'l2';
}

/**
 * The painted footprint of a CHARGER stall in the 2D plan, in the CAR'S frame:
 * `len` along the car, `wid` across it, centred on the parked car and turned to
 * its bearing (chargerStallFrame). The 9.8 x 4.0 car with room round it. One
 * home, so the stall and the reservation ring drawn over it (Stall.tsx,
 * ReservationGlow.tsx) cannot disagree about its outline.
 */
export function chargerStallPaint(type: 'dcfc' | 'l2'): { len: number; wid: number } {
  return { len: 12.4, wid: type === 'dcfc' ? 7.2 : 6.4 };
}

// ---- Pull-through bays -------------------------------------------------------
// The bay centrelines are the ONE statement of where a car drives through the
// operations building and the wash hall. bayStalls() parks cars on them, the
// router drives straight north along them, and structurePlan.ts cuts the door
// openings on them — so a door can never again be drawn where no car goes.
// (The 3D shells used to derive door positions with a pre-X-flip formula that
// put the service doors 60 units east of the service bays.)
export const SERVICE_BAY_XS = [120, 138] as const;
export const WASH_BAY_XS = [168, 186, 204] as const;
/** Plan y of a car parked in any bay (between the south entry and north exit). */
export const BAY_STALL_Y = 41;

function bayStalls(washCount: number, serviceCount: number): StallState[] {
  const stalls: StallState[] = [];
  // Pull-through bays: enter south door driving north, exit rear (north). angle 0 = facing north.
  for (let i = 0; i < serviceCount; i++) {
    stalls.push({
      id: `SVC-${String(i + 1).padStart(2, '0')}`, type: 'service', status: 'available',
      vehicleId: null, position: { x: SERVICE_BAY_XS[0] + i * 18, y: BAY_STALL_Y, angle: 0 },
    });
  }
  for (let i = 0; i < washCount; i++) {
    stalls.push({
      id: `WASH-${String(i + 1).padStart(2, '0')}`, type: 'wash', status: 'available',
      vehicleId: null, position: { x: WASH_BAY_XS[0] + i * 18, y: BAY_STALL_Y, angle: 0 },
    });
  }
  return stalls;
}

function stagingStalls(count: number): StallState[] {
  const stalls: StallState[] = [];
  let n = 0;
  for (const run of PARK_RUNS) {
    for (let i = 0; i < run.n && n < count; i++) {
      n++;
      stalls.push({
        id: `STAGE-${String(n).padStart(2, '0')}`, type: 'staging', status: 'available',
        vehicleId: null,
        position: { x: run.x0 + i * run.dx, y: run.y0 + i * run.dy, angle: run.angle },
      });
    }
  }
  return stalls;
}

export function generateStallsV2(
  // stagingCount 115 -> 113: the founder's 13 -> 12 cut on the TW and TE temp columns.
  // It is a CAP, not a target — stagingStalls() stops at the runs' own total — so the
  // old default silently over-declared by 2 once the columns shrank.
  // The chargers default to the build being drawn (chargerBuild.ts): 10 fast + 30
  // standard as built, 20 + 15 in the 20-post build-out, 30 + 0 in the 30-post build.
  dcfcCount = chargerBuildSpec().dcfc, l2Count = chargerBuildSpec().l2, washCount = 3, stagingCount = 113, serviceCount = 2,
): StallState[] {
  return [
    ...chargingStalls(dcfcCount, l2Count),
    ...bayStalls(washCount, serviceCount),
    ...stagingStalls(stagingCount),
  ];
}

// ---- Routing (continuous-flow circulation; consumed by SimulationEngine) ----
// Charging: enter a flanking northbound lane from the south boulevard and ride it
// to the stall's row, turn in head-first, and back straight out into the lane (DCFC
// and L2 alike). The car then heads NORTH to the collector — service/wash is
// straight ahead through the forecourt.
// Bays are full pull-through: out the rear into the 30ft apron, then left
// (west link) or right (east aisle) to parking or the egress gate.
// Collectors are two-way; west aisle is northbound; east aisle southbound.

type Pt = { x: number; y: number };

// The canopy band: from just west of the westernmost gap lane to just east of the easternmost (it was typed as x 60..222,
// 20u west of the old west lane; the canopies were spread west on 2026-12-03 and the west lane stands at 44.5, 10u east of
// the west avenue's northbound drive line, so the margin is 4u: half a car and a little).
const inCanopy = (p: Pt) => p.y >= CANOPIES[0].y - 2 && p.y <= CANOPIES[0].y + CANOPIES[0].h + 2
  && p.x > GAP_LANES.westOfA - 4 && p.x < GAP_LANES.eastOfC + 2;
const inBays = (p: Pt) => p.y < FORECOURT_Y - 6 && p.y > REAR_LANE_Y + 6 && p.x > 64 && p.x < 220;

// ---- NE overflow: TWO zones, two different lanes ----------------------------
//
// These used to be ONE predicate (`inTemp`, x 222..272, y 28..164) covering the N1 row
// AND the TW/TE block, and it routed everything it caught up TEMP_LANE_X to y=36.
// TEMP_LANE_X is 247; N1 stall 5 sits at x=247 and spans 246.16..251.84. So the single
// route into the N1 row drove the length of a parked car. The zones are separated here
// and each gets its own lane: the block rides TEMP_LANE_X, the row rides N1_LANE_Y.
//
// The bounds are DERIVED from PARK_RUNS, not retyped, so moving a column moves the
// predicate with it. Half a stall footprint plus a design-vehicle width of slack on
// each side, in RENDER UNITS (staging nominal is 10 x 18 ft = 6.37 x 11.47 u; a car
// lying on the x axis is 18 ft deep on x and 10 ft wide on y).
const RUN = (id: string) => PARK_RUNS.find((r) => r.id === id)!;
const runSpan = (id: string) => {
  const r = RUN(id);
  return { x0: r.x0, x1: r.x0 + (r.n - 1) * r.dx, y0: r.y0, y1: r.y0 + (r.n - 1) * r.dy };
};
/** The retail-style temp block: the TW and TE columns facing each other across
 *  TEMP_LANE_X. Served by the aisle, north-south. */
const inTempBlock = (p: Pt) => {
  const w = runSpan('TW'), e = runSpan('TE');
  return p.x > w.x0 - 8 && p.x < e.x0 + 8 && p.y > w.y0 - 8 && p.y < w.y1 + 8;
};
/** The open N1 overflow row along the top of the NE zone. Served by N1_LANE_Y,
 *  east-west — it is a single row, so a car sidesteps in off a lane BELOW it. */
const inN1 = (p: Pt) => {
  const r = runSpan('N1');
  return p.x > r.x0 - 8 && p.x < r.x1 + 8 && p.y > r.y0 - 8 && p.y < r.y0 + 8;
};

/** Legs from a position onto the NORTH collector (the main artery). */
function toCollector(from: Pt): Pt[] {
  if (inBays(from)) {
    // pull through the rear and drain east, as the lane graph's one-way apron does (the west end is the electrical yard)
    const exitX = EAST_AISLE_X;
    return [
      { x: from.x, y: REAR_LANE_Y },
      { x: exitX, y: REAR_LANE_Y },
      { x: exitX, y: NORTH_LANE_Y },
    ];
  }
  if (inTempBlock(from)) {
    // temp block: sidestep into the central aisle, then north
    return [
      { x: TEMP_LANE_X, y: from.y },
      { x: TEMP_LANE_X, y: NORTH_LANE_Y },
    ];
  }
  if (inN1(from)) {
    // N1 row: back out SOUTH onto its own approach lane, then east to the avenue
    // and down. Never up TEMP_LANE_X — that is what drove through N1 stall 5.
    return [
      { x: from.x, y: N1_LANE_Y },
      { x: EAST_AISLE_X, y: N1_LANE_Y },
      { x: EAST_AISLE_X, y: NORTH_LANE_Y },
    ];
  }
  if (inCanopy(from)) {
    // gas-pump exit: sidestep into the flanking lane, then north
    const lane = gapLaneX(from.x);
    return [
      { x: lane, y: from.y },
      { x: lane, y: NORTH_LANE_Y },
    ];
  }
  if (from.x < 26) {
    // west parking: pull out, ride the west aisle north
    return [
      { x: WEST_AISLE_X, y: from.y },
      { x: WEST_AISLE_X, y: NORTH_LANE_Y },
    ];
  }
  if (from.x > 278) {
    // east parking: east aisle is southbound — ride the full ring back up
    return [
      { x: EAST_AISLE_X, y: from.y },
      { x: EAST_AISLE_X, y: SOUTH_LANE_Y },
      { x: WEST_AISLE_X, y: SOUTH_LANE_Y },
      { x: WEST_AISLE_X, y: NORTH_LANE_Y },
    ];
  }
  // south band (ingress road / queue / south rows): west aisle north
  return [
    { x: from.x, y: SOUTH_LANE_Y },
    { x: WEST_AISLE_X, y: SOUTH_LANE_Y },
    { x: WEST_AISLE_X, y: NORTH_LANE_Y },
  ];
}

/** Final legs from the NORTH collector into a stall. */
function fromCollector(stall: Pt): Pt[] {
  if (stall.y < FORECOURT_Y) {
    // bays: straight in through the forecourt throat
    return [
      { x: stall.x, y: NORTH_LANE_Y },
      { x: stall.x, y: stall.y },
    ];
  }
  if (inTempBlock(stall)) {
    // temp block: ride the central aisle to depth, sidestep in
    return [
      { x: TEMP_LANE_X, y: NORTH_LANE_Y },
      { x: TEMP_LANE_X, y: stall.y },
      { x: stall.x, y: stall.y },
    ];
  }
  if (inN1(stall)) {
    // N1 row: collector east -> avenue north -> the N1 approach lane, then
    // sidestep NORTH into the stall. The stall row sits ABOVE this lane.
    return [
      { x: EAST_AISLE_X, y: NORTH_LANE_Y },
      { x: EAST_AISLE_X, y: N1_LANE_Y },
      { x: stall.x, y: N1_LANE_Y },
      { x: stall.x, y: stall.y },
    ];
  }
  if (inCanopy(stall)) {
    // gas-pump entry: ride the flanking lane to depth, sidestep in
    const lane = gapLaneX(stall.x);
    return [
      { x: lane, y: NORTH_LANE_Y },
      { x: lane, y: stall.y },
      { x: stall.x, y: stall.y },
    ];
  }
  if (stall.x > 278) {
    // east parking: collector east → east aisle south → stall
    return [
      { x: EAST_AISLE_X, y: NORTH_LANE_Y },
      { x: EAST_AISLE_X, y: stall.y },
      { x: stall.x, y: stall.y },
    ];
  }
  if (stall.x < 26) {
    // west parking: ring down the east aisle, back along the south collector
    return [
      { x: EAST_AISLE_X, y: NORTH_LANE_Y },
      { x: EAST_AISLE_X, y: SOUTH_LANE_Y },
      { x: WEST_AISLE_X, y: SOUTH_LANE_Y },
      { x: WEST_AISLE_X, y: stall.y },
      { x: stall.x, y: stall.y },
    ];
  }
  // south parking rows: east aisle down, along the south collector
  return [
    { x: EAST_AISLE_X, y: NORTH_LANE_Y },
    { x: EAST_AISLE_X, y: SOUTH_LANE_Y },
    { x: stall.x, y: SOUTH_LANE_Y },
    { x: stall.x, y: stall.y },
  ];
}

/** Route from a current position to an assigned stall. */
export function routeToStall(from: Pt, stall: Pt): Pt[] {
  return [...toCollector(from), ...fromCollector(stall)];
}

/** Route from a current position out the egress gate. */
export function routeToEgress(from: Pt): Pt[] {
  // already in the south band → straight along the south collector to the gate
  if (from.y > CANOPIES[0].y + CANOPIES[0].h && from.x >= 26 && from.x <= 278) {
    return [
      { x: from.x, y: SOUTH_LANE_Y },
      { x: EGRESS.x, y: SOUTH_LANE_Y },
      { ...EGRESS },
    ];
  }
  if (from.x > 278) {
    return [
      { x: EAST_AISLE_X, y: from.y },
      { x: EAST_AISLE_X, y: SOUTH_LANE_Y },
      { x: EGRESS.x, y: SOUTH_LANE_Y },
      { ...EGRESS },
    ];
  }
  // everywhere else: get to the collector, ride the east aisle down, gate
  return [
    ...toCollector(from),
    { x: EAST_AISLE_X, y: NORTH_LANE_Y },
    { x: EAST_AISLE_X, y: SOUTH_LANE_Y },
    { x: EGRESS.x, y: SOUTH_LANE_Y },
    { ...EGRESS },
  ];
}

/** Route a fresh arrival from the ingress gate to a holding spot on the queue row. */
export function routeToQueue(queueX: number): Pt[] {
  return [
    { x: INGRESS.x, y: SOUTH_LANE_Y },
    { x: WEST_AISLE_X, y: SOUTH_LANE_Y },
    { x: WEST_AISLE_X, y: QUEUE_Y },
    { x: queueX, y: QUEUE_Y },
  ];
}
