// ============================================================================
// TwinMotionDriver — Tier-A hyperreal motion off the LIVE backend twin.
//
// The twin (OTTO-Q) owns the DISCRETE truth: which vehicle is in which state /
// stall. This driver owns the PHYSICAL MOTION between those states, using the
// real car-driving stack in src/engine/motion:
//   • KinematicCar  — rear-axle bicycle model (no lateral slide, real arc-turns)
//   • PathTracker   — pure-pursuit steering along the one-way LaneGraph routes
//   • idm           — Intelligent Driver Model: keeps gaps, queues, never stacks
//   • traffic       — leader-finding + a StallLedger (one car per stall)
//
// On each snapshot it holds a stable per-vehicle stall assignment and, on a
// state change, routes the car along the real one-way lanes to its new stall;
// the rAF loop then DRIVES it there with the kinematic + IDM stack. Vehicles
// arrive at the gate, taxi in, queue behind each other, and park facing the
// right way — they never teleport, slide, or overlap.
//
// Runs only in backend-twin mode (active sim_run + offline engine NOT running).
// ============================================================================
import { publishVehiclePorts, vehicleDrawnAs, vehiclePort } from '@/lib/ottoChargeArm/vehiclePort';
import { publishVehicleModels, vehicleModelKey } from '@/lib/fleetModels/vehicleModel';
import { fleetModelKeyFor, type FleetModelKey } from '@/lib/fleetModels/assign';
import { cleanSessionProgram } from '@/lib/ottoCleanArm/cleanSession';
import { cleanProgramFor } from '@/lib/ottoCleanArm/cleanPrograms';
import { slideOfCarX } from '@/lib/ottoCleanArm/chargeArmBeside';
import { stopFor, type FoundItem } from '@/lib/ottoCleanArm/foundItems';
import { KinematicCar, DEFAULT_CAR_PARAMS, wrapAngle } from "./motion/KinematicCar";
import { type Pt } from "./motion/PathTracker";
import { buildRail, pointAt, stepRail, RailLocks, setCornerObstacles, startOnHeading, hairpins, drawnClearance, NODE_STOP, type Rail, type RailBody } from "./motion/RailFlow";
import { allStructureSolids, parkedBox, bodyHitsBox, boxGap, type OBox } from "@/lib/structurePlan";
import { findLeader, StallLedger, CAR_BODY_LENGTH, CAR_BODY_WIDTH, type MovingCar } from "./motion/traffic";
import { buildDepotLanes, U_TURN_COST, LaneGraph } from "./motion/LaneGraph";
import { ArmGate, type ArmStallInput } from "./motion/armGate";
import { CleanGate, cabinCleanOf, cabinStopOf, chargeArmFacts, type CabinClean, type CleanStallInput } from "./motion/cleanGate";
import { WashGate, type WashBayInput } from "./motion/washGate";
import { readHallDoorMode, type DoorCar, type HallDoorMode } from "./motion/hallDoorGate";
import { TireGate, type TireBayInput } from "./motion/tireGate";
import { liftStore } from "./motion/liftStore";
import { tireJobFor, type TireJob } from "@/lib/ottoTire/tireProgram";
import { tireStepOf, type TireSession } from "@/lib/ottoTire/tireSession";
import { planFor, readWheelWalls, type WheelWallStock } from "@/lib/ottoTire/wheelWall";
import type { WashSession } from "@/lib/ottoWash/washSession";
import { poseStore } from "./motion/poseStore";
import { doorStore } from "./motion/doorStore";
import { useDepotStore, type StallStatus } from "@/store/depotStore";
import { useVehicleStore } from "@/store/vehicleStore";
import { useSimulationStore } from "@/store/simulationStore";
import type { Vehicle, VehicleStatus } from "@/engine/types";
import type { TwinSnapshot, TwinLeg } from "@/lib/ottoTwin";
import { stallDownInFrame, stuckDoorDowns, sameDown, type ChargerDown } from "@/lib/chargerFaults";
import {
  INGRESS, EGRESS, gapLaneX, SOUTH_LANE_Y, REAR_LANE_Y, PARK_RUNS, TEMP_LANE_X,
  WEST_AISLE_X, EAST_AISLE_X, NORTH_LANE_Y, N1_LANE_Y, QUEUE_Y, FORECOURT_Y, planFromDbFeet, generateStallsV2,
  chargerStallFrame,
} from "@/lib/sitePlan";
import { DISCONNECT_SECONDS, applyArmTimings, type ArmPhase } from "@/lib/ottoChargeArm/armStateMachine";
import { isArmHome, type ArmSession } from "@/lib/ottoChargeArm/roboticService";
import { CHARGER_BUILDS, chargerBuildFor, chargerBuildVersion, setChargerBuild } from "@/lib/chargerBuild";
import { towardFor } from "@/lib/ottoChargeArm/depotPlacement";
import type { CleanSession } from "@/lib/ottoCleanArm/cleanSession";

type Lane = "dcfc" | "l2" | "wash" | "service" | "staging";

const NORTH = -Math.PI / 2; // facing north (−y) in the y-down logical frame

// ── DEPOT WALL CLOCK ────────────────────────────────────────────────────────
// The renderer's clock (useSimulationStore.simTime) is SECONDS SINCE LOCAL
// MIDNIGHT; the twin's sim_clock is an ISO instant. Everything that compares
// the two — the OTTO-CHARGE ARM's `simTime - serviceStartTime`, the tooltip's
// time-remaining — is garbage unless BOTH sides are converted with the same
// offset, so the conversion lives here, once.
const DEPOT_TZ = "America/Chicago";
const DEPOT_TZ_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: DEPOT_TZ, hour12: false,
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
});
/** Depot-local offset from UTC, in ms, at instant `atMs`. Recomputed per
 *  snapshot rather than per frame: Intl formatting 60×/s is real cost and the
 *  offset only moves at a DST boundary. */
function depotOffsetMs(atMs: number): number {
  const p: Record<string, string> = {};
  for (const part of DEPOT_TZ_PARTS.formatToParts(new Date(atMs))) p[part.type] = part.value;
  const asUtc = Date.UTC(
    Number(p.year), Number(p.month) - 1, Number(p.day),
    Number(p.hour) % 24, Number(p.minute), Number(p.second),
  );
  if (!Number.isFinite(asUtc)) return 0;
  return asUtc - Math.floor(atMs / 1000) * 1000;
}

// Taxi motion is RAIL-CONSTRAINED (see motion/RailFlow.ts): pose = arc position
// on the route polyline; following/intersections/column-docking are enforced by
// projection + locks. There is no steering heuristic and no deadlock ladder —
// lane discipline and no-overlap are structural.
const REVERSE_HOLD_MAX = 6;   // give up a blocked back-out, go forward instead
/** Ceiling of the on-screen motion multiplier (setViewMult). It is the playback
 *  ceiling itself — ottoq_set_playback hard-clamps speed_x at 8, and the cockpit's
 *  slider (useTwinControl MAX_SPEED_X) stops there — so at every speed the backend
 *  will run, the cars move at the speed the world does.
 *
 *  It was 3 (founder spec 2026-07-25) while play was capped at 3 too. When play
 *  went to 8x (9449c2c) motion stayed at 3x, so above 3x the world outran the
 *  cars: a dispatch wave left the stalls at 8x and drained at 3x, and for the
 *  length of the wave the depot on screen was behind the twin it draws. Replayed
 *  on the fresh 0682752c start (twinRun.fresh0922.json, 8x): stopped 12.6% ->
 *  3.2% of taxi time, stuck 71 -> 0 (TwinMotionDriver.flow.test.ts). Lifted
 *  2026-09-22; Chase: "your decision ... as long as everything works and nothing
 *  is sacrificed." At 1-3x nothing changes. */
export const MAX_VIEW_MULT = 8;
// COMMIT-AND-HOLD (physical service dwell): the twin advances on big ticks, so a
// charge often COMPLETES in the backend before the renderer finishes the drive-in
// — the car used to get yanked to staging mid-approach and never visibly dock.
// A car committed to a service stall must ARRIVE + dwell a real-time FLOOR before
// any downstream state flip re-lanes it; then it resyncs to the CURRENT twin state
// (bounded catch-up, never a leg replay). CAP bounds the hold under extreme churn.
const DWELL_FLOOR_MS = 12000; // min visible dock — a charge/wash is always SEEN
const DWELL_CAP_MS = 45000;   // hard ceiling on the hold (Phase-2 also uses this)
// DWELL_FLOOR_MS IS REAL WALL-CLOCK MILLISECONDS AND THAT IS DELIBERATE, but it
// was load-bearing for something it had no business gating and is not any more.
// Stated here because it cost a founder-visible outage and should not be
// re-derived:
//
//  · IT NO LONGER GATES THE ARMS. serviceWindow() used to be gated on the
//    `playback` state this floor expires, so twelve REAL seconds after docking a
//    still-charging car lost its service window and no arm could start a mate.
//    The window is now gated on the car's POSE (physicallyParked), which does not
//    expire. This constant governs VISIBILITY ONLY: how long a dock is shown
//    before a downstream twin flip may re-lane the car.
//
//  · FOR VISIBILITY, WALL-CLOCK IS THE RIGHT DOMAIN. "A human must see it" is a
//    claim about the operator's real seconds. Convert this to sim seconds and at
//    the 8x continuous-play ceiling a 12-sim-second dock flashes past in 1.5 real
//    seconds — exactly the thing the floor exists to prevent. Scaling it with
//    playback would defeat it.
//
//  · THE COST, STATED HONESTLY. At 8x, 12 real seconds is 96 SIM seconds during
//    which the renderer may lag the twin. That surface is much smaller than it
//    was — a flip that names a different SERVICE stall is no longer held at all
//    (see reconcile) — but it is not zero. RECOMMENDED, NOT DONE HERE because it
//    changes behaviour nobody has asked to change: release the hold on
//    `floorMet(e) || simFloorMet(e)`, a second ceiling of ~20 SIM seconds, so the
//    lag is bounded in the twin's domain as well as the operator's. That is a
//    one-line addition and it wants its own measurement of the replays.
// ── "PHYSICALLY IN ITS STALL" — the gate on every service window, and so on
// every arm mate. See physicallyParked(). Both are POSE tolerances, not timers.
//
// POSITION. An arrival snaps EXACTLY onto the stall centre (tickMotion) and an
// initial-snapshot car is created AT it, so a genuinely parked car measures 0.00u
// off; this tolerance only has to survive a layout refresh nudging a stall. It is
// deliberately BELOW the 1.8u at which the stability branch's residue repair
// re-rails a car, so the two can never disagree in the unsafe direction: a car in
// the 1.5–1.8u band is "not parked" (no window, no mate) and is also not yet being
// repaired. 1.5u = 0.72 m at the cockpit's 0.4785 m/unit.
const PARKED_POS_EPS = 1.5;
// HEADING. The dock blend swings the body while the car is still MOVING and the
// arrival then sets `car.heading = stallHeading` exactly, so a parked car measures
// 0.000 rad off. The tolerance is for a car frozen mid-turn on top of its own
// stall, which is not a body an arm should reach for. 0.25 rad = 14.3°.
const PARKED_HEADING_EPS = 0.25;
// ON THE STALL POSE, for the OTTO-CLEAN ARM. Its wand goes into the cabin through the
// door with a few centimetres to spare (cleanArmClearance.test.ts), so the parked
// tolerance above (0.72 m, 14°) is far too loose for it: the arm is fixed to the stall
// and works to a car standing exactly where the stall puts it. An arrival snaps onto
// the stall pose exactly, so a docked car measures 0.000 on both; a car anywhere else
// is not cleaned. 0.04u = 1.9 cm; 0.01 rad is 2.5 cm at the car's nose.
const CLEAN_POSE_EPS = 0.04;
const CLEAN_HEADING_EPS = 0.01;
const DEPART_TTL = 90;        // a departing car that can't reach egress despawns
const MAX_ACTIVE_DEPARTING = 12; // deploy waves leave in packets, not all at once
const MAX_ACTIVE_ENTERING = 6;   // arrival waves enter in packets too (gate backpressure)
const MAX_ACTIVE_SERVICE_APPROACH = 5; // batch charger/bay reassignments back out
                                       // in packets — else every parked staging
                                       // car reverses at once into mutual gridlock
// GATE QUEUE GEOMETRY. A rendered car body is 9.8 units long (VehicleDot draws
// 4.0 x 9.8; 10.2 until 2026-09-28), so both of these must clear a full car length or arrivals
// materialize INTERPENETRATING nose-to-tail on the approach road — which is what
// the busy_day fixture replay showed: queue pairs 7.2–8.0u apart, bodies exactly
// parallel (|cos| = 1.00), overlapping by ~2u each. They were 6 and 8.
const SPAWN_CLEARANCE = 11;   // don't materialize a car onto another one
const SPAWN_PITCH = 11;       // one car length + ~1.2u of visible gap
// …AND THE QUEUE MUST STAY INSIDE THE INGRESS GATE'S CATCHMENT.
// LaneGraph.route() takes the NEAREST lane node as a car's origin, and on the
// approach road (y = 213) the ingress stub (200, 210) stops being nearest past
//   (x-200)² + 3² = (275-x)² + 41²   →   x = 247.1
// where the SE ring corner (275, 172) takes over. A car spawned east of that
// routes AROUND the outside of the ring instead of in through the gate; because
// its first route segment then points ~180° behind it, it starts a back-out it
// can never finish while boxed in by the queue, and it sits frozen at the gate
// holding a stall claim for a stall 120u away. Widening the pitch alone pushed
// the tail of the queue to x = 290 and produced exactly that.
const QUEUE_MAX_X = 244;      // last slot: 200 + 6 + 3*11 = 239, comfortably inside
// …AND THE QUEUE DRIVES ONE LINE. Each queued arrival used to be routed from its own
// slot straight at the gate throat, so the cars behind the first ran converging
// diagonals: on every capture the pair at slots 217 and 228 ended up with the
// second car's path 1.8u off the first car's centre — past RailFlow's 1.7u "in my
// path" band — and it drove into the back of the car it was queued behind
// (side-by-side at (210-220, 210): 22 of live0922's 41 overlap samples, 14 of
// fresh0922's). A queued car now rides the approach road's own line (its slot's y)
// to GATE_QUEUE_TURN_X and turns in from there, so every car in the queue is on the
// path of the one behind it.
const GATE_QUEUE_TURN_X = INGRESS.x + 8;
/** run statuses that still own the depot. Must match isLiveRunStatus in
 *  OperatorConsole / useTwinFeed — `paused` is LIVE, so a pause holds the scene
 *  and only a terminal status (completed / aborted) clears it. */
const LIVE_RUN_STATUSES = new Set(["running", "active", "paused"]);

// SMOOTHNESS: a rail car's pose heading is the segment TANGENT. RailFlow's
// roundCorners() now replaces each routed vertex with a real turn arc, so the
// tangent is continuous through a corner — but a re-rail mid-taxi and a spawn
// can still hand the body a large step change.
// Applied straight to the body that reads as a single-frame heading SNAP of up to
// ~110°. Instead we ease the rendered heading toward the tangent at a bounded
// angular rate so a corner sweeps as a quick believable turn. This is PURELY
// cosmetic: the car's x/y still track the rail exactly and following/no-overlap
// are position-based (RailFlow), so lane discipline and the no-gridlock
// guarantees are untouched.
const MAX_TURN_RATE = 3.0; // rad/s — a 90° corner sweeps in ~0.5s
// A CAR ONLY TURNS BECAUSE IT IS MOVING. The rate limiter above was per-SECOND
// only, so a car that had stopped — at an intersection stop bar, in a queue,
// parked on its stall — went on rotating about its own centre at the full
// 3 rad/s (172°/s) until its heading caught the target. Nothing about that is a
// car: it is the body swinging while the wheels stand still, which is exactly
// the founder's "the rear bumper turns or slides diagonally at the intersection".
// Measured on the busy_day fixture, replayed against origin/main @ 22ec3f6 and
// against this tree with the same probe (1,158,074 car-steps either way):
//
//     main @ 22ec3f6   234 spin steps, 211 of them at the full 3.0 rad/s cap
//                      (peak yaw rate exactly 3.0000 rad/s)
//     this tree        0
//
// A "spin step" is one motion step in which a body's heading changed while it
// translated less than 0.001u. The 23 that are not at the cap are the last step
// of each swing, where the ease clamps to the remaining angle instead.
//
// So yaw is budgeted per unit of TRAVEL as well as per second: a stopped car
// gets a budget of exactly zero. YAW_PER_UNIT is a rate limiter, not a bicycle
// model — 2.5 rad/u lets the heading track every corner the rails actually
// contain, while the speed term binds below ~1.2 u/s, where the whip was
// visible.
//
// DRAWN CURVATURE — peak |Δheading| per unit translated, per car-step, same
// busy_day replay, reported at several minimum-displacement floors because the
// statistic is meaningless without one (a near-zero denominator sends the ratio
// anywhere). Floors in units of travel:
//
//                       0u       0.001u    0.01u     0.05u     0.1u
//     main @ 22ec3f6    22.6339  22.6339   13.3333    2.8949   1.4867
//     this tree          2.5000   2.5000    2.5000    2.5000   1.4973
//
// Read the ROW, not one cell. On main the peak collapses 22.63 → 2.89 as the
// floor rises, which is the spin defect showing up as division by an almost
// stationary car — the same 234 steps counted above, not a real corner. After
// the change the cap binds flat at 2.5000 across every floor, so the number is
// a property of the limiter rather than of the sampling. That flatness is the
// evidence; a single headline figure here is not, and an earlier version of
// this comment claimed "was 7.44", which reproduces under no floor tried.
//
// Making it the
// car's true minimum-radius curvature instead (tan(maxSteer)/wheelbase ≈ 0.091)
// was measured and is NOT shippable against these rails: the routed corners are
// far tighter than 11u, so the heading fell behind and crab rose from 1831 to
// 9863 bad steps. That needs tangent-continuous route geometry, not a tighter cap.
const YAW_PER_UNIT = 2.5; // rad of yaw per unit travelled
/** Arc length over which a docking car swings from the rail tangent to the
 *  parked heading. 10u makes a 90° charger dock a 0.157 rad/u swing. */
const DOCK_BLEND = 10;
/** Does this rail already END pointing the way the car parks? Then there is
 *  nothing for the dock blend to do, and blending anyway turns the body toward
 *  its parked heading while the path is still curving into the final straight
 *  — the car drawn up to 44° off its direction of travel on the old DCFC
 *  S-curve pull-in. Every charger stall is entered nose first now, along the
 *  stall's own 60° axis, on a last leg that already points the way the car parks. */
//
// Measured over the five captures: identical overlap (288 pair-samples, 33
// on-screen pairs) and less crab everywhere — burst 1.78% -> 1.64% of travel
// drawn >20° off its direction, rec 1.56% -> 1.19%, fresh0922 2.13% -> 1.99%,
// busy_day 0.94% -> 0.86%. (Measured when the L2 stalls were still sidestep docks
// that ended sideways; since 2026-09-28 no charger dock does.)
const DOCK_ALIGNED = 0.2; // rad
function arrivesAligned(r: Rail, dock: number): boolean {
  const n = r.pts.length;
  if (n < 2) return false;
  const a = r.pts[n - 2], b = r.pts[n - 1];
  return Math.abs(wrapAngle(Math.atan2(b.y - a.y, b.x - a.x) - dock)) < DOCK_ALIGNED;
}
/** Below this much travel in one step a car does not turn: the spin-step floor above (and turnRadius.replay.test's).
 *  2.5 rad/u still lets a CREEPING car turn faster than its own travel (a car easing off its stop bar at 0.02 u/s turned
 *  0.12° in 0.0008u on fresh0922 once the south collector was centred and an S1 cusp stood at the SW stop bar), which is
 *  the same body-swinging-on-the-spot the per-unit budget exists to stop. */
const SPIN_FLOOR_U = 0.001;
function easeHeading(current: number, target: number, dt: number, speed: number): number {
  if (Math.abs(speed) * dt < SPIN_FLOOR_U) return current;
  const d = wrapAngle(target - current);
  const maxStep = Math.min(MAX_TURN_RATE, Math.abs(speed) * YAW_PER_UNIT) * dt;
  if (d > maxStep) return wrapAngle(current + maxStep);
  if (d < -maxStep) return wrapAngle(current - maxStep);
  return target;
}

// backend vehicle_state (+ any stall it already holds) → { lane, render status,
// stall status }. The stall matters for ONE case — see 'arrived_at_gate' below.
function mapState(
  state: string,
  stallId?: string | null,
): { lane: Lane | "gate" | null; vstatus: VehicleStatus; sstatus: StallStatus } | null {
  switch (state) {
    case "charging_dcfc": return { lane: "dcfc", vstatus: "charging", sstatus: "charging" };
    case "charging_l2": return { lane: "l2", vstatus: "charging", sstatus: "charging" };
    case "in_wash_bay": return { lane: "wash", vstatus: "washing", sstatus: "servicing" };
    case "in_detail_bay": return { lane: "wash", vstatus: "detailing", sstatus: "servicing" };
    case "in_service_bay": return { lane: "service", vstatus: "maintenance", sstatus: "servicing" };
    case "charge_complete_holding":
    case "service_complete_holding":
    case "staged_awaiting_service":
    case "staged_for_departure": return { lane: "staging", vstatus: "staging", sstatus: "occupied" };
    // incident triage: a retrieved (towed-in) vehicle docks in its reserved staging stall
    case "emergency_staged": return { lane: "staging", vstatus: "maintenance", sstatus: "occupied" };
    // INTERRUPTED WORKFLOW (parking doctrine case 3): an out-of-service vehicle
    // inside the depot parks VISIBLY with maintenance status — the one case that
    // wants stationary parking. Previously fell through to the off-map default
    // and the car vanished frame-to-frame mid-depot.
    case "out_of_service": return { lane: "staging", vstatus: "maintenance", sstatus: "occupied" };
    // ENTRANCE PILEUP FIX: OTTO-Q's congestion fallback PARKS a gate arrival in a
    // staging stall (sets current_stall_id) but deliberately KEEPS the state
    // 'arrived_at_gate' so decide_tick retries it for a charger every tick.
    // Mapping on state alone drew every one of those already-parked cars stacked
    // on the entrance road — the "massive pile up at the gate". If the car
    // already holds a stall, it is NOT waiting at the gate: render it AT the
    // stall it was parked in.
    case "arrived_at_gate":
      return stallId
        ? { lane: "staging", vstatus: "staging", sstatus: "occupied" }
        : { lane: "gate", vstatus: "staging", sstatus: "occupied" };
    // WITHDRAWN, BUT STILL HERE. `out_of_service` and `tow_requested` mean the
    // vehicle is physically in the depot and NOT assignable — not that it
    // left. Falling through to the default treated them as a departure: the
    // car drove to the egress and despawned, and any open OTTO-Q command was
    // closed with the false reason "vehicle left the depot before reaching the
    // commanded stall". It never left; it was withdrawn.
    //
    // Freeze it in place holding its stall, which is what an unassignable
    // vehicle actually does to depot capacity. (`out_of_service` is handled
    // above, with this same mapping.)
    case "tow_requested":
      return { lane: "staging", vstatus: "maintenance", sstatus: "occupied" };
    default: return null; // deployed / en_route / offline → off-map (departure)
  }
}

// depot center (LOT {x:6,y:6,w:288,h:200}) — perimeter cars nose OUTWARD from it
const DEPOT_CX = 150;
const DEPOT_CY = 106;

/** Is this staging stall under a PERIMETER CARPORT (the W/E/S runs)?
 *
 *  Tested against the SAME PARK_RUNS carport rectangles the stalls are generated
 *  from, not an id range: STAGE-01..82 happens to be the carports today and stops
 *  being true the moment the staging count changes. The NE block (N1 row, TW/TE
 *  columns) has no carport rect and is therefore open intake staging. */
function isCarportStall(x: number, y: number): boolean {
  for (const r of PARK_RUNS) {
    const c = r.carport;
    if (!c) continue;
    if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) return true;
  }
  return false;
}

/** Renderer stall TYPE → motion lane.
 *
 *  A Record lookup, never `as Lane`. An unknown stall type must be unable to
 *  reach a cast — this codebase has twice been taken down by an unmapped enum
 *  value sailing through a seam — so it yields undefined and the caller falls
 *  back to intake staging, which is the safe side. */
const STALL_TYPE_LANE: Record<string, Lane | undefined> = {
  dcfc: "dcfc", l2: "l2", wash: "wash", service: "service", staging: "staging",
};

// lanes where a car parks to be SERVICED (must be seen docked before moving on)
const SERVICE_LANES = new Set<Lane>(["dcfc", "l2", "wash", "service"]);
const isServiceLane = (l: Lane | "gate" | null): boolean =>
  l != null && SERVICE_LANES.has(l as Lane);

// The drive corridors a parked car is SERVED from, in render units: north-south
// avenues by x, east-west lanes by y. Imported from sitePlan rather than retyped, so
// moving an aisle moves the parked headings with it.
const AISLE_X = [WEST_AISLE_X, TEMP_LANE_X, EAST_AISLE_X];
const LANE_Y = [REAR_LANE_Y, N1_LANE_Y, NORTH_LANE_Y, SOUTH_LANE_Y, QUEUE_Y];

/** How far BEHIND the parked nose the pull-in approach point sits, in render units
 *  (~one design vehicle). Exported so the geometry test measures the real offset
 *  rather than a copy of it. */
export const APPROACH_BACK_U = 9;

// ── LEAVING A STALL ─────────────────────────────────────────────────────────
// Every charger stall, DCFC and L2, is ANGLED 60° to its gap lane since
// 2026-09-28 (sitePlan.chargingStalls), leaning the way the lane runs: a car turns
// in off the lane along the stall's own axis, drives in nose first, and leaves by
// BACKING OUT into that lane and swinging to face north (chargerBackOut). The
// stalls were perpendicular head-in for part of that day, and pull-alongside
// before it — an S-curve in and a forward lean out, where two lean-outs from one
// column could commit their merges from inside their stalls and finish on top of
// each other.

// What a widened corner has to clear (RailFlow.roundCorners): every built
// structure, and every stall's parked-car footprint whether or not it is
// occupied now — a rail outlives the occupancy it was built under. Both as the
// shapes they are: an angled charger car and its cabinet are not square to the plan.
//
// Both belong to the CHARGER BUILD being drawn (chargerBuild.ts: canopy B is standard
// chargers as built and fast chargers in the 20-post build-out, and canopy C too in the
// 30-post build), so they are rebuilt,
// and handed to the corner-widening again, whenever the build changes.
let layoutCache: { v: number; stalls: OBox[]; structures: OBox[] } | null = null;
/** `stalls`: every stall's parked-car footprint, occupied or not. `structures`: every
 *  built solid, as the shape it is — what a back-out's swing must not sweep. */
function layoutBoxes(): { stalls: OBox[]; structures: OBox[] } {
  const v = chargerBuildVersion();
  if (!layoutCache || layoutCache.v !== v) {
    const stalls = generateStallsV2().map((st) => parkedBox(st.position));
    const structures = allStructureSolids().map((k) => k.box);
    setCornerObstacles([...structures, ...stalls]);
    layoutCache = { v, stalls, structures };
  }
  return layoutCache;
}
layoutBoxes();
/** Body-to-obstacle margin a back-out's swing must keep (u). */
const SWING_CLEAR = 0.2;
/** Where a staging back-out stops, its body keeps this much from every other stall's
 *  footprint (u): the straight gives up as much as it takes, up to CUSP_SHORTEN_MAX. */
const CUSP_CLEAR = 2;
const CUSP_SHORTEN_MAX = 1.5;
/** Where a car bound for a bay may leave the north collector, relative to the bay's
 *  own line (u along the collector), nearest first (routeToStall's bay branch). */
const BAY_TURN_SHIFTS = [0, 1, -1, 2, -2, 3, -3, 4, -4];
/** Body-to-structure margin that turn must keep, as drawn (u). */
const BAY_TURN_CLEAR = 0.2;

// ── ENTERING A GAP LANE ─────────────────────────────────────────────────────
// A charger-bound car is routed to (gx, SOUTH_LANE_Y - 2): a physical point 2u
// north of the south boulevard's CENTRELINE. But a westbound car drives 3.2u
// north of that centreline (the drive-on-the-right offset), so its route reached
// the gap junction on its own lane, stepped 1.2u SOUTH — behind itself — to the
// entry point, and only then turned north: a hairpin inside ~2u of travel,
// which drew as the car pivoting on the spot at every gap-lane mouth (the
// busiest turning hot spots in both captures). The route now turns ONCE, at
// (gx, the car's own lane line), with the whole gap lane ahead of it for the
// corner's fillet.
export function gapEntry(route: Pt[], gx: number): Pt[] {
  const n = route.length;
  if (n < 3) return route;
  const v = route[n - 2];
  // only a car arriving ALONG the south boulevard; anything else keeps its route
  if (Math.abs(v.y - SOUTH_LANE_Y) > 5) return route;
  const corner = { x: gx, y: v.y };
  return Math.abs(v.x - gx) > 6
    ? [...route.slice(0, n - 1), corner]   // drive on along the lane to the corner
    : [...route.slice(0, n - 2), corner];  // the junction vertex IS the corner
}
/**
 * Where an angled charger stall's axis crosses the centreline of its gap lane: the
 * point a car turns in at, and the point its back-out finishes at. `facing` is the
 * stall's parked heading (parkedHeading). A stall whose axis runs along the lane (the
 * legacy pull-alongside row) has no crossing, and turns in at its own row.
 */
export function chargerTurnIn(stall: Pt, facing: number, gx = gapLaneX(stall.x)): Pt {
  const c = Math.cos(facing);
  if (Math.abs(c) < 0.2) return { x: gx, y: stall.y };
  const t = (stall.x - gx) / c;
  return { x: gx, y: stall.y - t * Math.sin(facing) };
}

/**
 * How far a car parked (or pulling in) along a charger stall's axis must reverse
 * straight before a full-lock swing to NORTH finishes on its gap lane's centreline,
 * from where it is now. Negative means the swing would overshoot the lane: the car is
 * still too near it to back out.
 */
function chargerBackOutStraight(car: KinematicCar): number {
  const h = car.heading;
  const nx = -Math.cos(h);
  if (Math.abs(nx) < 1e-6) return 0;
  const R = car.params.wheelbase / Math.tan(EXIT_STEER);
  const k = (wrapAngle(NORTH - h) >= 0 ? 1 : -1) / R;
  // over the swing the car moves -(sin(NORTH) - sin h)/k across the lane (see chargerBackOut)
  const arcDx = -(Math.sin(NORTH) - Math.sin(h)) / k;
  return (gapLaneX(car.x) - car.x - arcDx) / nx;
}

/** A back-out waits while aisle traffic is within this of its finishing line (u)
 *  and up to MERGE_BACK_U behind the spot (≈3 s at cruise). */
const BACKOUT_LANE_LAT = 6;
const MERGE_BACK_U = 26;
/** A charger back-out (chargerBackOut) sweeps its lane from ~5u to ~16u south of its
 *  stall: a neighbour's back-out under way within this of its start or finish shares
 *  that lane. */
const CHARGER_BACKOUT_REACH = 16;
/** A staging back-out holds while a neighbour's committed back-out is this close to
 *  its car or its finishing point (u): a staging back-out ends ~18u out from its stall
 *  centre, and two parked neighbours are 5.7-6.7u apart. */
const STAGING_BACKOUT_REACH = 14;
/** How far either side of the gap lane's centreline a car counts as standing in it. */
const CHARGER_BACKOUT_LANE_LAT = 4.5;
/** A moving car this close to where a charger back-out would finish holds it (one car
 *  length plus a margin, measured centre to centre). */
const CHARGER_BACKOUT_NEAR = 12;
/** How far UP the lane from its finishing spot a charger back-out's swing reaches,
 *  centre to centre: the tail enters the lane's body ~10.6u north of the finish, and
 *  a body standing there reaches another half-length further (15.7u; 20 keeps the
 *  margin the perpendicular stalls this replaced had). */
const CHARGER_BACKOUT_SWEEP_AHEAD = 20;
/** Half the south collector's paved width, measured from its centreline
 *  (SOUTH_LANE_Y ± 6): a body this close to SOUTH_LANE_Y is ON the collector. */
const COLLECTOR_HALF_WIDTH = 6;
/** A back-out whose tail ends within this of a collector stream's car envelope counts
 *  as reaching into it. */
const COLLECTOR_TAIL_MARGIN = 0.3;
/** Along the collector, a car STANDING this close (centre x to the back-out's finishing
 *  x) would be touched by the tail: half a car length, half the tail's width, 1u spare. */
const CHARGER_BACKOUT_COLLECTOR_NEAR = 8.5;
/** Along the collector, a car MOVING this close holds the back-out: beyond it, the
 *  claim published across its stream (backOutClaims) is inside the 26u it looks ahead,
 *  with room to stop from full speed (13 u/s at 9 u/s² is 9.4u). */
const CHARGER_BACKOUT_COLLECTOR_SIGHT = 30;
/** How far (plan units) a twin stall's database position may sit from the renderer
 *  stall it maps to. Seed, database and renderer are built from one site plan, so
 *  a real match is ~0; a stall pitch is >= 5.7u, so 2u cannot pick a neighbour. */
const POSITION_MATCH_U = 2;
/** The slowest a timed leg may pace a car (u/s): 2u/s = 0.96 m/s, a walk. */
const MIN_PACE = 2;
// A staging car backs out: straight for EXIT_STRAIGHT, then on full lock until it
// has swung EXIT_SWING toward its way out. The straight leg is a car length less a
// little: turning the wheel sooner swings the nose into the cars parked either
// side (pitch 5.7u on the perimeter, 6.7u in the temp block, body 4.0u wide).
// Full lock is R = 6/tan(0.5) = 11u, so the swing is 13.4u of arc and the car
// ends 7.5 + 11·sin70° = 17.8u out from its stall centre — inside the 15.5u temp
// aisle (face to face) with room for its half-width. (Sizing the back-out to each
// aisle's depth instead — a full 90° swing onto the S rows' collector lane — was
// measured and is WORSE: busy_day overlap 95 -> 121, the arm-gate replay 104 ->
// 133, because the longer straight reverse keeps the body beside its neighbours
// for longer.)
const EXIT_STRAIGHT = 7.5;
const EXIT_SWING = (70 * Math.PI) / 180;
const EXIT_STEER = 0.5;
/** A route whose opening is still this far off the car's heading after
 *  startOnHeading would pivot the car to take it (drivenCost prices that). */
const OPENING_KINK = (30 * Math.PI) / 180;
/** A body this close to a lane's passing bodies (u) stands in that lane. */
const CLAIM_MARGIN = 0.3;
/** How far a car leaving a staging back-out drives before its start is no longer
 *  claimed: by then it has crossed into, or joined, its own lane. */
const CUSP_CLAIM_S = 15;

/** Where a rail that starts off the road joins it, and the lane's direction there:
 *  the polyline's second vertex, pointing toward its third — and the streams the car
 *  crosses getting there (RailFlow waits for those too). */
function mergeOf(pts: Pt[], graph: LaneGraph): NonNullable<Rail["merge"]> | undefined {
  if (pts.length < 2) return undefined;
  const m = pts[1];
  const nx = pts.length >= 3 ? pts[2] : pts[1];
  const px = pts.length >= 3 ? pts[1] : pts[0];
  const dx = nx.x - px.x, dy = nx.y - px.y, L = Math.hypot(dx, dy);
  if (L < 1e-6) return undefined;
  const cross = graph.streamsCrossed(pts[0], pts[1]);
  return { x: m.x, y: m.y, hx: dx / L, hy: dy / L, ...(cross.length ? { cross } : {}) };
}

/** Drop consecutive points closer than 1e-3u: two legs spliced end to start
 *  repeat their shared point, and a zero-length segment gives corner rounding
 *  no direction to work with. */
function dedupe(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-3) out.push(p);
  }
  return out;
}

/** The corridor nearest `v`, or null when none is usable — an empty candidate list,
 *  a non-finite coordinate, or a corridor lying exactly ON the stall (no side to be
 *  on). Null means "not established", and the caller falls back rather than guessing
 *  a side from a degenerate number. */
function nearestCorridor(v: number, candidates: number[]): number | null {
  if (!Number.isFinite(v)) return null;
  let best: number | null = null;
  let bd = Infinity;
  for (const c of candidates) {
    if (!Number.isFinite(c)) continue;
    const d = Math.abs(v - c);
    if (d < bd) { bd = d; best = c; }
  }
  return best != null && bd > 1e-6 ? best : null;
}

/** Parked heading for a stall. Charger stalls are angled and face their declared
 *  bearing (north-east or north-west, toward their canopy's spine); bays face NORTH
 *  (pull-through toward the rear apron).
 *  A staging car noses AWAY from the aisle that serves it, so the pull-in approach
 *  point (APPROACH_BACK_U behind the nose, see routeToStall) is staged on the AISLE SIDE of
 *  the stall rather than the wrong side of the column.
 *
 *  MEASURED, and stated exactly rather than rounded up: this fixed the SIDE for every
 *  staging stall — approaches from the wrong side of the serving aisle went 12/113 → 0/113.
 *  It does NOT put every approach point inside a painted lane body: 67 of 113 land inside
 *  one, and all 24 W-column points sit just outside theirs. That is a setback question for
 *  the perimeter carports, not a side question, and it is not what this change claims.
 *
 *  WHY THIS IS DERIVED FROM THE AISLE AND NOT THE DEPOT CENTRE. This used to read
 *  `sx < DEPOT_CX ? PI : 0` — face away from the middle of the lot. That is right for
 *  the four PERIMETER runs, where "away from the centre" and "away from the aisle"
 *  are the same direction, and WRONG for an interior block. Measured on the 158-stall
 *  replan: the TW column sits at x=233.5, east of the lot centre (150), so the centroid
 *  rule pointed it EAST — but TW is the WEST column of the temp block and its aisle is
 *  TEMP_LANE_X=247, on its EAST. All 12 TW stalls were therefore approached from
 *  x=224.5, the back side, 9u FARTHER from their aisle instead of 9u nearer; the other
 *  101 staging stalls measured -9.00u (correct) and TW measured +9.00u.
 *
 *  Deriving the side from the nearest corridor makes the rule local, so a column added
 *  or moved inside the lot is served correctly without anyone re-deriving a centroid.
 *  The centroid test is kept as the FALLBACK for the case where no corridor can be
 *  established, so this stays a total function. */
export function parkedHeading(lane: Lane, angleDeg: number, sx: number, sy: number): number {
  // Charger stalls, DCFC and L2, are ANGLED (sitePlan.chargingStalls): the stall's
  // declared compass bearing IS the parked heading — 60 = north-east (west column),
  // 300 = north-west (east column). A bearing of 0 or 180 is the pull-alongside row
  // this replaced, whose cars faced north.
  if (lane === "dcfc" || lane === "l2") {
    return angleDeg % 180 !== 0 ? wrapAngle(chargerStallFrame(angleDeg).heading) : NORTH;
  }
  if (lane === "wash" || lane === "service") return NORTH;
  const vertical = angleDeg === 90 || angleDeg === 270; // east-west oriented column
  if (vertical) {
    const aisle = nearestCorridor(sx, AISLE_X);
    if (aisle == null) return sx < DEPOT_CX ? Math.PI : 0; // fallback: lot centre
    return sx < aisle ? Math.PI : 0;                       // aisle east→face W, west→face E
  }
  const row = nearestCorridor(sy, LANE_Y);
  if (row == null) return sy < DEPOT_CY ? NORTH : Math.PI / 2; // fallback: lot centre
  return sy < row ? NORTH : Math.PI / 2;                       // lane south→face N, north→face S
}

interface Entry {
  id: string; // stable vehicle id (also the map key) — lets any rail-swap
              // release this car's node/mouth locks without threading the id
  car: KinematicCar;
  tracker: Rail | null; // the RAIL the car is riding; null = parked
  /** active back-out maneuver: reverse `straight` units with the wheels centred,
   *  then on a fixed arc for `remaining` distance (with a rear-clearance hold);
   *  the rail is rebuilt at the cusp. */
  reverse: {
    remaining: number; steer: number; straight?: number;
    /** where a staging back-out will finish, and which way it will then point —
     *  the spot to check for oncoming aisle traffic before starting */
    end?: { x: number; y: number; hx: number; hy: number };
    committed?: boolean;
    /** a charger back-out (chargerBackOut): it also waits for its neighbours */
    charger?: boolean;
  } | null;
  /** the car has just finished a STAGING back-out and still stands across a lane it
   *  is not joining: its rail start is claimed on that lane (streamClaims) */
  cuspClaims?: boolean;
  /** where this car is headed — rails are rebuilt toward this after reverses
   *  and watchdog re-routes */
  dest: { kind: "stall"; lane: Lane; x: number; y: number; heading: number } | { kind: "egress" } | null;
  lane: Lane | "gate" | null;
  stallId: string | null;
  /** this driver chose the stall: the twin named none, or named one that stayed taken (read with ownStall only) */
  guessed?: boolean;
  stallHeading: number;
  vstatus: VehicleStatus;
  oem: string;
  soc: number;
  /** human fleet id + make from the twin (av_id 'twin-sim-026', 'Waymo') —
   *  the tooltip shows THESE, never the raw uuid */
  avId: string;
  make: string;
  /** seconds a reverse maneuver has been held by rear traffic */
  holdFor: number;
  /** seconds spent in 'departing' (TTL-despawned so a cork can never persist) */
  departFor: number;
  /** commit-and-hold service dwell: "enroute" = driving to a service stall,
   *  "docked" = arrived + dwelling, "released" = floor met, truth flows again */
  playback: "enroute" | "docked" | "released";
  /** performance.now() when the car docked at its service stall (null until) */
  dwellStartMs: number | null;
}

/** A dwell leg's service window, parsed once per snapshot.
 *  `stall` is the RENDERER stall id the dwell happens at, or null when the leg
 *  named no stall the layout can resolve (which is not the same as "any stall"
 *  — see serviceWindow()). */
interface DwellWindow {
  startMs: number;
  durationS: number;
  stall: string | null;
  seq: number;
}

/** An OTTO-Q stall assignment the driver has accepted and is now honouring. */
interface CommandedStall {
  command_id: string;
  /** RENDERER stall id (already translated from the twin uuid at accept time) */
  renderStallId: string;
  /** sim instant by which the vehicle should have arrived; null = no deadline */
  notAfterSim: string | null;
  /** wall clock when the command was accepted — the basis for arrival deviation */
  acceptedAtMs: number;
  /** true once the vehicle has physically docked at the commanded stall */
  arrived: boolean;
  /** set when the twin's state put the vehicle in a lane this stall is not in */
  laneMismatch: string | null;
}

/** What the driver reports back up the wire once a command resolves. */
export interface MotionOutcome {
  command_id: string;
  vehicle_id: string;
  status: "completed" | "rejected";
  /** seconds between accepting the command and physically docking */
  transit_s: number;
  reason: string | null;
}

class TwinMotionDriver {
  private rafId: number | null = null;
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private last: number | null = null;
  private graph = buildDepotLanes();
  /** Where a car arriving at a junction along a heading waits for it: clear of the
   *  nearest stream crossing its way in (LaneGraph.stopDistance; RailFlow NODE_STOP). */
  private stopFor = (id: string, heading: number): number => this.graph.stopDistance(id, heading, NODE_STOP);
  /** every lane's drive line (straight runs), precomputed for streamClaims */
  private driveLines = [...this.graph.lanes.values()].flatMap((lane) => {
    const pts = LaneGraph.offsetRight(lane.pts, this.graph.offsetOf(lane.id));
    const out: { a: Pt; ux: number; uy: number; L: number; mx: number; my: number; rx: number; ry: number }[] = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 1e-6) continue;
      out.push({ a, ux: (b.x - a.x) / L, uy: (b.y - a.y) / L, L, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, rx: Math.abs(b.x - a.x) / 2, ry: Math.abs(b.y - a.y) / 2 });
    }
    return out;
  });
  private ledger = new StallLedger();
  /** intersection-node + charger-column-mouth locks (rails traffic control) */
  private locks = new RailLocks();
  private entries = new Map<string, Entry>();
  /** twin stall uuid → renderer stall id (from the depot layout) — lets the
   *  renderer park each car in the twin's EXACT assigned stall, so OTTO-Q's
   *  spatial decisions (nearest-wash, cuOpt picks) are literally what you see. */
  private twinStall = new Map<string, string>();
  /** A RECORDED DAY (src/day) turns this on: a car waits for the stall the twin names, and never keeps a guess in its place.
   *  Off for the live twin, whose motion budgets were measured without it (docs/RECORDED-DAY.md, "Each car in its own stall"). */
  private ownStall = false;
  /** the cars that wait for the stall the twin names: the tick each one is at, and how many ticks it has waited */
  private stallWaits = new Map<string, { clock: number; ticks: number }>();
  /** Renderer stall ids whose OTTO-CHARGE ARM is still mated, per the latest snapshot. */
  private twinTethered = new Set<string>();
  /** Renderer stall ids whose charger the twin reports Faulted, per the latest snapshot (stallDownOf kind 'fault').
   *  Both evaluations of the charge arm read it: a faulted charger ends its session now, whatever the stall's
   *  cleaning arm is doing (roboticService.armSessionInput). Rebuilt wholesale each reconcile, like the tethers. */
  private twinChargerFaulted = new Set<string>();
  /** Renderer stall ids whose charging-hall door the twin reports stuck shut (otto-q-core 0859; stuckDoorDowns, kind
   *  'door'). The curtains draw these down. Not a charger fault: the car inside keeps its charge. Rebuilt each reconcile. */
  private twinDoorStuck = new Set<string>();
  /** Seconds of demate still owed per renderer stall id, measured at snapshot time.
   *  Resolved HERE, against the snapshot's own sim clock, so no consumer has to convert
   *  a backend sim timestamp into the renderer's seconds-of-day frame — mixing those two
   *  domains is a bug this codebase has paid for repeatedly. */
  private twinTetherLeftS = new Map<string, number>();
  /** 'mate' | 'charging' | 'demate', as reported by the twin. See stallTetherRemainingS. */
  private twinTetherDirection = new Map<string, string>();
  /** ArmPhase the backend says this stall's robot is in. */
  private twinTetherPhase = new Map<string, string>();
  /** vehicle id -> RENDERER stall id OTTO-Q is holding for it. Rebuilt every snapshot. */
  private twinReservedFor = new Map<string, string>();
  /** THE DEPART GATE. One arm session per DCFC stall, stepped against the sim
   *  clock in tickMotion; a car may not begin to move out of a stall whose arm
   *  is not in a movement-permitted phase. See motion/armGate.ts. */
  private armGate = new ArmGate();
  /** THE OTTO-CLEAN ARMS: one session per fast-charger stall, stepped beside the
   *  charge arms. The ONE evaluation of that arm — CleanArm.tsx draws it, the doors
   *  are written from it, and armReleases() reads it. See motion/cleanGate.ts. */
  private cleanGate = new CleanGate();
  /** vehicle id -> the twin's cabin clean of it by a stall's arm (0758), rebuilt every snapshot. */
  private cabinCleans = new Map<string, CabinClean>();
  /** vehicle id -> its fleet model, as the twin's row names it; rebuilt every snapshot. It picks a cleaning arm's program. */
  private vehicleModels = new Map<string, FleetModelKey>();
  /** Items the cleaning arms found in cabins this run (otto-q-core 0814's feed, useFoundItems). The twin's; read only. */
  private foundItems: readonly FoundItem[] = [];
  /** The feed's items, as the engine published them. An empty list when the run has none or the feed is not there. */
  setFoundItems(items: readonly FoundItem[]) {
    this.foundItems = items;
  }
  /** The item this car's cleaning arm stands still for now, or null. For the stall's flag and the car's card. */
  foundItemFor(vehicleId: string): FoundItem | null {
    const nowMs = this.simNow();
    return nowMs ? stopFor(this.foundItems, vehicleId, nowMs)?.item ?? null : null;
  }
  /** THE WASH MACHINES: one rollover gantry session per wash bay, stepped beside the arms.
   *  The ONE evaluation of that machine: WashGantry.tsx draws it, a detail seat's doors are
   *  written from it, and armReleases() reads it. See motion/washGate.ts. */
  private washGate = new WashGate();
  /** The OTTO-TIRE machine in each service bay (otto-q-core 0842), the wash gate's shape. See motion/tireGate.ts. */
  private tireGate = new TireGate();
  /** vehicle id -> its seat in a bay as the twin publishes it (0762 `bay_seat`), epoch ms on the
   *  backend's sim clock, and the renderer stall the twin places it on. Rebuilt every snapshot. */
  private baySeats = new Map<string, { sinceMs: number | null; endsMs: number | null; stall: string | null; work: string[] | null; brakes: boolean }>();
  /** What OTTO-Q says each service bay's wheel walls hold (otto-q-core 0864 `wheel_walls`), by RENDERER stall id.
   *  Null while the twin says nothing of the walls: an older engine, or no run. */
  private wheelWalls: Map<string, WheelWallStock> | null = null;
  /** sim-clock instant (ms) at which the arm sessions were last stepped. The arms
   *  are paced by the SIM clock, not by the motion dt — same choice ChargingArm
   *  makes, and the reason the view multiplier never runs the robot by itself. */
  private armSimMs: number | null = null;
  /** Renderer stall ids → stall type, refreshed each reconcile. The gate needs the
   *  TYPE (only dcfc carries an arm) every motion tick, and tickMotion must not be
   *  re-scanning the depot store's 158 stalls to find it. */
  private stallTypes = new Map<string, string>();
  /** Renderer stall ids → stall CENTRE, refreshed each reconcile alongside
   *  stallTypes. `physicallyParked()` is asked once per entry per motion tick
   *  (stepArms) and again per entry in flush(); scanning the depot store's 158
   *  stalls for each of those would be a per-frame O(cars × stalls) sweep. */
  private stallPos = new Map<string, { x: number; y: number }>();
  /** Layout gate: when a run activates, the bridge calls expectLayout() and
   *  snapshots BUFFER until the layout fetch settles — otherwise the first
   *  snapshot places the fleet on zone stalls and the layout's arrival triggers
   *  a fleet-wide reshuffle (everyone backing out at once). Defaults true so
   *  tests / standalone use need no ceremony. */
  private layoutSettled = true;
  private pendingSnap: TwinSnapshot | null = null;
  /** roster fingerprint (ids+status+stall+soc) — setVehicles only fires when it changes */
  private lastRosterKey = "";
  /** run the current entries belong to — a snapshot from a DIFFERENT run resets
   *  the scene instead of flooding 100+ stale cars toward the egress at once */
  private runId: string | null = null;
  /** was the last-seen run live? A run that STOPS keeps the same sim_run_id, so
   *  the run-switch check below never fires and the scene kept drawing the last
   *  known car positions forever — which read as "Stop doesn't clear the depot".
   *  The backend does empty the depot on stop; only the renderer lagged.
   *  Tracked as live-vs-terminal, NOT as `=== "running"`: `paused` is a LIVE
   *  status (see isLiveRunStatus / useTwinFeed) and pausing must hold the scene
   *  exactly where it is, never clear it. */
  private lastRunLive: boolean | null = null;
  /** deploy-wave stagger: departures beyond MAX_ACTIVE_DEPARTING wait parked
   *  here and are released as active departers reach the egress */
  private departQueue: string[] = [];
  /** false until the first reconcile after clear(): the initial snapshot places the
   *  existing fleet parked in-place; after that, ANY newly-seen vehicle drives in
   *  from the ingress (kills the mid-run teleport-spawn when a state hop lands
   *  between two polls, e.g. deployed → charging). */
  private primed = false;
  /** operator hold. Motion is frozen in place (poses HOLD exactly where they are,
   *  mid-lane) while true; snapshot reconcile still runs, so a car whose backend
   *  state changed while paused simply resumes toward its new target instead of
   *  teleporting. */
  private paused = false;
  // ── OTTO-Q ORCHESTRATION INBOX ────────────────────────────────────────────
  // OTTO-Q says WHICH STALL and BY WHEN. Everything else — the route, the
  // speed, the spacing, the parked heading — stays here, in the motion stack,
  // exactly as an AV's own autonomy would own it. The orchestrator never
  // touches a pose.
  //
  // The twin's own state machine still decides WHAT SERVICE a vehicle needs
  // (charging vs washing vs staging). A command names a stall INSIDE that
  // decision. If OTTO-Q names a stall in a lane the twin's state does not
  // support, the command is not forced — the mismatch is recorded and the
  // vehicle follows the twin. Fighting the backend would produce exactly the
  // two-systems-one-vehicle problem the single funnel exists to prevent.
  private commanded = new Map<string, CommandedStall>();
  /** arrival reports waiting to be drained by the command bus */
  private motionOutcomes: MotionOutcome[] = [];

  // ── OTTO-Q command subscriber ─────────────────────────────────────────────

  /**
   * Accept (or decline) an `assign_stall` directive.
   *
   * Returns `true` on acceptance, or a REASON STRING on refusal. Refusing is a
   * first-class outcome, not a failure: the motion system is the authority on
   * what it can physically do, and a real fleet API refuses the same way. Every
   * refusal names the thing that is missing so the operator is never left
   * guessing why a car did not move.
   *
   * Deliberately does NOT route the car here. Routing happens in `reconcile`
   * against the next world frame, so a command and a snapshot can never race to
   * assign the same vehicle two different rails.
   */
  acceptStallCommand(input: {
    command_id: string;
    vehicle_id: string;
    /** TWIN stall uuid — translated to a renderer stall id here */
    twin_stall_id: string | null | undefined;
    not_after_sim: string | null;
  }): true | string {
    const { command_id, vehicle_id, twin_stall_id, not_after_sim } = input;

    if (!twin_stall_id) return "command carries no stall id";
    if (!this.entries.has(vehicle_id)) {
      return "vehicle is not present in the rendered scene — nothing to move";
    }
    if (this.twinStall.size === 0) {
      return "depot layout has not loaded — stall ids cannot be resolved yet";
    }
    const renderStallId = this.twinStall.get(twin_stall_id);
    if (!renderStallId) {
      return `stall ${twin_stall_id} does not map to a rendered stall — the scene draws fewer stalls than the twin defines`;
    }

    // The ledger is the one-car-per-stall authority. If another vehicle already
    // holds this stall, accepting would let the renderer park two cars in one
    // place — refuse rather than produce a scene that lies.
    const holder = this.ledger.holderOf(renderStallId);
    if (holder && holder !== vehicle_id) {
      return `stall ${renderStallId} is already held by ${holder}`;
    }

    // Re-issue of a command already being honoured: accept idempotently.
    const existing = this.commanded.get(vehicle_id);
    if (existing && existing.command_id === command_id) return true;

    // A NEW command for a vehicle that already had one supersedes it. The old
    // one is reported so the bus can close its record instead of leaking it.
    if (existing && !existing.arrived) {
      this.motionOutcomes.push({
        command_id: existing.command_id,
        vehicle_id,
        status: "rejected",
        transit_s: (performance.now() - existing.acceptedAtMs) / 1000,
        reason: `superseded by ${command_id} before the vehicle arrived`,
      });
    }

    this.commanded.set(vehicle_id, {
      command_id,
      renderStallId,
      notAfterSim: not_after_sim,
      acceptedAtMs: performance.now(),
      arrived: false,
      laneMismatch: null,
    });
    return true;
  }

  /**
   * Hand back every command that has resolved since the last call, and clear
   * them. The bus turns these into terminal ledger entries.
   */
  drainMotionOutcomes(): MotionOutcome[] {
    const out = this.motionOutcomes;
    this.motionOutcomes = [];
    return out;
  }

  /** Which stall a vehicle currently holds, if any. */
  /**
   * Is the OTTO-CHARGE ARM still mated to whatever is in this stall?
   *
   * This is OTTO-Q's answer, not the renderer's animation clock. The arm component
   * runs its own local cycle off serviceStartTime/serviceDuration; that clock can
   * finish while the backend is still holding the car, and a car shown driving out of
   * a stall the orchestrator has locked is exactly the lie this flag exists to stop.
   * Unknown stall ids answer false — same fail-safe direction as vehicleMayMove.
   */
  isStallTethered(rendererStallId: string): boolean {
    return this.twinTethered.has(rendererStallId);
  }

  /**
   * Seconds of DEMATE still owed on this stall as of the last snapshot, or null when
   * the arm is not on its way out. Lets the arm animate unlatch → extract → retract
   * against OTTO-Q's real deadline instead of a free-running local clock.
   *
   * DIRECTION MATTERS, and this is the trap: the backend tether now also covers the
   * INBOUND mate and the charge itself, so `tethered` alone is true in three
   * different situations that mean different things. Handing an 18.5 s reach or a
   * 120 s charge lease to a consumer expecting a release countdown would have the
   * arm animating a retraction it is nowhere near starting. Outbound only.
   *
   * An older backend publishes no direction at all; before the mate lifecycle
   * existed every tether WAS a demate, so undefined reads as 'demate'.
   */
  stallTetherRemainingS(rendererStallId: string): number | null {
    if (!this.twinTethered.has(rendererStallId)) return null;
    const dir = this.twinTetherDirection.get(rendererStallId) ?? "demate";
    if (dir !== "demate") return null;
    return this.twinTetherLeftS.get(rendererStallId) ?? DISCONNECT_SECONDS;
  }

  /**
   * Which way the arm is going at this stall — 'mate' (reaching in), 'charging'
   * (locked and delivering) or 'demate' (pulling out). Null when no robot is
   * holding this stall. Reported by the twin; nothing here decides it.
   */
  stallArmDirection(rendererStallId: string): string | null {
    return this.twinTetherDirection.get(rendererStallId) ?? null;
  }

  /**
   * The backend's authoritative arm phase at this stall, in ArmPhase vocabulary.
   * Null when unknown — callers must treat that as "no information", never as
   * 'clear'. The renderer still runs its own reducer for smooth motion; this is
   * what OTTO-Q believes, and the two are fed the same timings.
   */
  stallArmPhase(rendererStallId: string): string | null {
    return this.twinTetherPhase.get(rendererStallId) ?? null;
  }

  /**
   * The stall OTTO-Q is holding for this vehicle, or null when it holds none.
   *
   * A pre-arrival reservation is the brain's answer to "where does this car
   * go", published on the snapshot as `stalls_status[].reserved_by`. Null means
   * OTTO-Q has not answered — NOT that the renderer should invent one.
   */
  reservedStallFor(vehicleId: string): string | null {
    return this.twinReservedFor.get(vehicleId) ?? null;
  }

  stallHeldBy(vehicleId: string): string | undefined {
    return this.ledger.stallOf(vehicleId);
  }

  // ── THE DEPART GATE ────────────────────────────────────────────────────────
  //
  // Founder, on the OTTO-CHARGE ARM: "stay connected the entire time until the
  // car is at desired SoC and then the arm gets ready to disconnect and retract
  // back … and THEN the vehicle can move."
  //
  // The last clause is this. `vehicleMayMove` has always been the definition of
  // it and nothing in the motion path called it, so a car could pull out of a
  // DCFC stall with the connector still in its port.
  //
  // THERE ARE FIVE DOORS OUT OF A PARKED STALL, and all five ask armReleases()
  // first. They carry a `DEPART GATE (n of 5)` marker each, numbered in file
  // order: the motion-residue re-rail, a lane re-assignment, the departure
  // launch, the TTL forced launch, and the departure queue's drain.
  //
  // FIVE IS A SWEEP, NOT A TALLY OF THE OBVIOUS ONES — an earlier revision of
  // this comment said "three", and the residue re-rail was in fact ungated
  // behind it: a car with 3.0u of position residue on a stall whose arm was
  // still at phase 'charging' was re-railed and drove away with the connector
  // in (measured at 104.88u from its stall; see the gate-1 site for the probe).
  // The sweep: motion begins ONLY by setting `e.tracker` or `e.reverse` on an
  // entry that has neither, and the only function that does that from rest is
  // assignRail(). Its five call sites are startDeparture() — itself reached
  // only from the departure launch, the TTL forced launch and the queue drain,
  // all gated — plus the residue re-rail (gated here), the overflow staging
  // pull-out, the first-sighting drive-in, and the new-stall re-assignment.
  // Those last three are UNREACHABLE for a docked car with an arm on it: the
  // overflow and re-assignment paths both need `lane !== e.lane` or a stall that
  // has gone down under the car (`claimDown`), which door 2 refuses before either
  // can run, and the drive-in path only fires for an id with no existing entry,
  // so there is no parked body for it to tear away.
  // The two remaining rebuildRail() sites — the reverse cusp and the 45 s
  // stationary watchdog — both require a tracker or a reverse to already exist,
  // so neither is a door out of rest.
  //
  // Deliberately NOT a hold on the ORCHESTRATOR's decision. OTTO-Q may re-task a
  // car whenever it likes; what is gated is the MOTION. That ordering is what
  // makes the gate terminate: the re-task is published (the roster status flips
  // to the twin's new truth), the flip is what tells the arm the session is over,
  // the arm demates, and only then does the car roll. Withholding the decision
  // instead would keep the arm latched forever waiting for a release that the
  // hold itself was suppressing.

  /**
   * May this car physically begin to move?
   *
   * TOTAL and fail-SAFE-open, in the sense the brief requires: a car that is not
   * in a DCFC stall, a stall no arm serves, a stall the gate has never seen, or a
   * car that is already rolling, is NOT held. Only a car sitting in an
   * arm-served stall whose arm is mid-cycle is. An L2 or staging car is
   * completely unaffected, and no absent signal can freeze anything.
   */
  private armReleases(e: Entry): boolean {
    // THE WASH MACHINE: a car in a wash bay stays put until its bay's gantry is home.
    if (e.lane === "wash" && e.stallId) {
      if (this.washGate.mayMove(e.stallId)) return true;
      this.armRefusals++;
      return false;
    }
    // THE TIRE MACHINE: a car in a service bay stays put until its bay's machine is home and the lift is down.
    if (e.lane === "service" && e.stallId) {
      if (this.tireGate.mayMove(e.stallId)) return true;
      this.armRefusals++;
      return false;
    }
    if (e.lane !== "dcfc" || !e.stallId) return true;
    // BOTH ROBOTS: the charge arm's connector out, and the cleaning arm home with the
    // car's doors shut. Either one holding is a hold.
    if (this.armGate.mayMove(e.stallId) && this.cleanGate.mayMove(e.stallId)) return true;
    this.armRefusals++;
    return false;
  }

  /** Stalls whose arm is currently holding its car — for the operator trace. */
  get armHolds(): string[] {
    return this.armGate.holding();
  }

  /** Stalls whose cleaning arm is holding its car — for the operator trace. */
  get cleanHolds(): string[] {
    return this.cleanGate.holding();
  }

  /** Wash bays whose machine is holding its car — for the operator trace. */
  get washHolds(): string[] {
    return this.washGate.holding();
  }

  /**
   * What the rollover machine in this wash bay is doing, or null when no session covers it.
   * The ONE evaluation: WashGantry.tsx draws exactly this.
   */
  washSessionAt(rendererBayId: string): WashSession | null {
    return this.washGate.session(rendererBayId);
  }

  /**
   * What the OTTO-TIRE machine in this service bay is doing, or null when no session covers it.
   * The ONE evaluation: TireBay.tsx draws exactly this.
   */
  tireSessionAt(rendererBayId: string): TireSession | null {
    return this.tireGate.session(rendererBayId);
  }

  /**
   * What OTTO-Q says this service bay's wheel walls hold. `undefined` while the twin says nothing of the walls (the
   * yard then draws its stand-in stock); `null` for a bay the twin gives no wall.
   */
  wheelWallAt(rendererBayId: string): WheelWallStock | null | undefined {
    if (!this.wheelWalls) return undefined;
    return this.wheelWalls.get(rendererBayId) ?? null;
  }

  /** Service bays whose tire machine is holding its car — for the operator trace. */
  get tireHolds(): string[] {
    return this.tireGate.holding();
  }

  /**
   * What the machine over this car's wash bay is doing, for its Q card, or null when the car is
   * not in a wash bay the machine is working for it in.
   */
  washBayFor(vehicleId: string): { phase: string; interior: boolean; done: boolean; t: number } | null {
    const e = this.entries.get(vehicleId);
    if (!e?.stallId || e.lane !== "wash") return null;
    const s = this.washGate.session(e.stallId);
    if (!s || (s.vehicleId !== vehicleId && s.completedFor !== vehicleId)) return null;
    return { phase: s.phase, interior: s.interior, done: s.phase === "home" && s.completedFor === vehicleId, t: s.t };
  }

  /**
   * What the OTTO-TIRE machine in this car's service bay is doing for it (otto-q-core 0842), or null when it works
   * for no car here: the session's phase, the tire job, the program step's sentence while it works, and whether it
   * has finished this car's program. The Q card reads it as it reads washBayFor.
   */
  tireBayFor(vehicleId: string): { phase: string; job: TireJob | null; step: string | null; done: boolean } | null {
    const e = this.entries.get(vehicleId);
    if (!e?.stallId || e.lane !== "service") return null;
    const s = this.tireGate.session(e.stallId);
    if (!s || (s.vehicleId !== vehicleId && s.completedFor !== vehicleId)) return null;
    return { phase: s.phase, job: s.job, step: tireStepOf(s)?.label ?? null, done: s.phase === "home" && s.completedFor === vehicleId };
  }

  /** The twin's seat for this car in a bay, as of the last snapshot (epoch ms, sim clock), or null. */
  baySeatFor(vehicleId: string): { sinceMs: number | null; endsMs: number | null } | null {
    const b = this.baySeats.get(vehicleId);
    return b ? { sinceMs: b.sinceMs, endsMs: b.endsMs } : null;
  }

  /**
   * What the OTTO-CLEAN ARM at this stall is doing, or null when no session covers it.
   * The ONE evaluation: CleanArm.tsx draws exactly this.
   */
  cleanSessionAt(rendererStallId: string): CleanSession | null {
    return this.cleanGate.session(rendererStallId);
  }

  /** The twin's word on the charging halls' stall doors (otto-q-core 0850). Held open until a snapshot says otherwise. */
  private hallDoors: HallDoorMode = "held_open";
  hallDoorMode(): HallDoorMode { return this.hallDoors; }
  /** The twin reports this stall's hall door stuck shut (otto-q-core 0859): the curtain is drawn down. */
  hallDoorStuck(rendererStallId: string): boolean { return this.twinDoorStuck.has(rendererStallId); }
  /** Every car as the yard draws it now, for the hall doors (hallDoorGate.doorOpenFor). */
  hallDoorCars(): DoorCar[] {
    const out: DoorCar[] = [];
    for (const [id, e] of this.entries) {
      const p = poseStore.get(id) ?? e.car;
      out.push({ x: p.x, y: p.y, heading: p.heading, moving: !!e.tracker || !!e.reverse, stallId: e.stallId });
    }
    return out;
  }

  /** The twin reports this stall's charger Faulted (ChargingArm lets go at once and starts no mate). */
  stallChargerFaulted(rendererStallId: string): boolean {
    return this.twinChargerFaulted.has(rendererStallId);
  }

  /** A car's fleet model as the twin's row names it, or null: what its cleaning arm's program and its drawn doors follow. */
  fleetModelOf(vehicleId: string): FleetModelKey | null {
    return this.vehicleModels.get(vehicleId) ?? null;
  }

  /** The cleaning arm at this stall is not home (ChargingArm keeps a latched connector in). */
  cleanArmBusy(rendererStallId: string): boolean {
    return this.cleanGate.busy(rendererStallId);
  }

  /**
   * What the stall's cleaning arm means for its charge arm, as of the last step: the facts armSessionInput reads.
   * ONE composition for the depart gate (stepArms) and for the drawn arm (ChargingArm.tsx), so they cannot differ.
   */
  cleanFactsAt(rendererStallId: string): { cleanBusy: boolean; cleanBlocksMate: boolean; cleanPortDoorsOpen: boolean } {
    return this.cleanGate.factsForChargeArm(rendererStallId);
  }

  /**
   * The charge arm's home on its rail at this stall, metres in the arm's slide: the rail's middle, or the park
   * position of the vehicle in the stall when its open door reaches the arm at the middle (the program's
   * `beside.parkX`, ottoCleanArm/chargeArmBeside.ts). The views pass it to mateSequence.stepMateSeq.
   */
  chargeParkSlideAt(rendererStallId: string): number {
    for (const [id, e] of this.entries) {
      if (e.stallId !== rendererStallId || e.lane !== "dcfc") continue;
      const parkX = cleanProgramFor(this.vehicleModels.get(id) ?? null).beside.parkX;
      if (parkX === undefined) return 0;
      const at = this.stallPos.get(rendererStallId);
      return slideOfCarX(parkX, at ? towardFor(at.x) : -1);
    }
    return 0;
  }

  /** The cleaning arm at this stall is out over the car (ChargingArm starts no mate). */
  cleanArmBlocksMate(rendererStallId: string): boolean {
    return this.cleanGate.blocksMate(rendererStallId);
  }

  /** The twin's cabin clean of this car by a stall's arm, as of the last snapshot, or null. */
  cabinCleanFor(vehicleId: string): CabinClean | null {
    return this.cabinCleans.get(vehicleId) ?? null;
  }

  /**
   * What the cleaning arm over this car's stall is doing, for its Q card, or null when the car is not on a
   * fast-charger stall that has one. `sideA` is the flank it cleans first: the one away from the charge port
   * (authored z = -toward), so the car's left on a west column and its right on an east one.
   */
  cabinArmFor(vehicleId: string): {
    phase: string; sideA: "left" | "right"; sideB: "left" | "right"; done: boolean; stops: ("a" | "b")[];
    waiting: boolean; portNotDone: boolean; portPartDone: boolean; widens: boolean[];
  } | null {
    const e = this.entries.get(vehicleId);
    if (!e?.stallId || e.lane !== "dcfc") return null;
    const s = this.cleanGate.session(e.stallId);
    if (!s || (s.vehicleId !== vehicleId && s.completedFor !== vehicleId)) return null;
    const at = this.stallPos.get(e.stallId);
    const sideA = (at ? towardFor(at.x) : 1) === 1 ? "left" : "right";
    return {
      phase: s.phase, sideA, sideB: sideA === "left" ? "right" : "left",
      done: s.phase === "home" && s.completedFor === vehicleId,
      // the flank of each door opening this car's program visits, in order (two on the generic car, four on a four-door car)
      stops: cleanSessionProgram(s).visits.map((v) => (v.flank === "far" ? "a" : "b")),
      // a stop at the door opening of the stop before it, now with all its doors open (that stop had one sliding door of two open)
      widens: cleanSessionProgram(s).visits.map((v, i, all) => i > 0 && all[i - 1].partial === true && all[i - 1].flank === v.flank),
      // the arm waits for the charge arm before it works the charger's side; or it went home with that side not done
      waiting: s.waiting === true,
      portNotDone: s.portNotDoneFor === vehicleId,
      // ...and it cleaned at least one door opening on that side (one whose doors are clear of the latched charge arm)
      portPartDone: s.portNotDoneFor === vehicleId && s.portPartDone === true,
    };
  }

  /**
   * How many times the depart gate has refused to start a car moving.
   *
   * Kept because it is the ONLY evidence the gate is doing anything at all. A
   * guard that is silently inert looks exactly like a guard that is working, and
   * this codebase has already shipped one of those (a cron reporting success
   * while every decision aborted). A zero here on a run with cars leaving
   * chargers means the gate is not engaging and something upstream — a missing
   * dwell window, an arm that never mated — should be looked at.
   */
  get armHoldRefusals(): number {
    return this.armRefusals;
  }
  private armRefusals = 0;

  /** What the arm on this stall is doing, or null when no arm session covers it.
   *  Null is an ANSWER — "this driver is not tracking an arm here" — and callers
   *  must read it that way rather than as a phase. */
  armPhaseAt(rendererStallId: string): ArmPhase | null {
    return this.armGate.phase(rendererStallId);
  }

  /** The depart gate's whole arm session on this stall (phase, progress, car), or null
   *  when no arm session covers it. The 2D plan draws the arm from it (Robots2D.tsx); the
   *  3D arm steps the same frame from the same facts (roboticService.playArmSession). */
  armSessionAt(rendererStallId: string): ArmSession | null {
    return this.armGate.session(rendererStallId);
  }

  /** How long this stall has been continuously refusing to release its car, in
   *  SIM seconds; 0 when it is not holding. Only the TRANSIENT phases run this
   *  clock — a 'charging' hold reads 0 however long the charge lasts, because
   *  that hold ends on a state and never on a duration (armGate's HOLD_CAP_S).
   *  Distinguishes "the arm finished" from "the cap fired", which look identical
   *  from armHolds alone. */
  armHeldForS(rendererStallId: string): number {
    return this.armGate.heldFor(rendererStallId);
  }

  /**
   * Advance every arm session by the SIM-clock delta since the last motion tick.
   *
   * Paced by simNow(), not by the motion dt: PHASE_SECONDS are real robot seconds
   * and a sim second IS a second of depot world time, so an 18.5 s mate plays in
   * 18.5 sim seconds whatever the view multiplier is doing. This is the same
   * clock ChargingArm reads through simClockTod(), which is what keeps the two
   * evaluations of the cycle in step.
   *
   * Before any snapshot has anchored the clock there is no sim time to step, so
   * every session simply holds — and a session that never advances never claims
   * an arm is engaged, because IDLE_SESSION is 'stowed'.
   */
  private stepArms() {
    const nowMs = this.simNow();
    let simDt = 0;
    if (nowMs) {
      if (this.armSimMs !== null) simDt = (nowMs - this.armSimMs) / 1000;
      this.armSimMs = nowMs;
    }
    // Feed EVERY dcfc stall the driver currently has a car in. A stall whose car
    // has gone (deployed off-map, despawned) drops out of this list, the gate
    // forgets it, and it stops holding anything — the arm has no car to be
    // attached to.
    const inputs: ArmStallInput[] = [];
    for (const [id, e] of this.entries) {
      if (!e.stallId || e.lane !== "dcfc") continue;
      inputs.push({
        stallId: e.stallId,
        stallType: this.stallTypes.get(e.stallId),
        vehicleId: id,
        // EXACTLY what ChargingArm reads off the roster for this car — the roster
        // is the shared fact that starts and ends both evaluations of the cycle.
        chargingState: e.vstatus === "charging",
        parked: this.serviceWindow(e) !== null,
        tetherRemainingS: this.stallTetherRemainingS(e.stallId),
        // the stall's cleaning arm, as of the previous step: ChargingArm reads the same
        ...this.cleanFactsAt(e.stallId),
        chargerFaulted: this.twinChargerFaulted.has(e.stallId),
        // where the base goes: the car's inlet as the twin says it, and its home while this car is in the stall
        port: vehiclePort(id),
        drawnAs: vehicleDrawnAs(id),
        toward: this.stallPos.get(e.stallId) ? towardFor(this.stallPos.get(e.stallId)!.x) : -1,
        parkSlideM: this.chargeParkSlideAt(e.stallId),
      });
    }
    this.armGate.step(simDt, inputs);

    // THE CLEANING ARMS, after the charge arms so each reads this step's charge-arm phase.
    // A clean is ACTIVE when the twin has this car's cabin clean in progress by this
    // stall's arm, still places the car here, and the car stands on its stall pose.
    const cleans: CleanStallInput[] = [];
    for (const [id, e] of this.entries) {
      if (!e.stallId || e.lane !== "dcfc") continue;
      const c = this.cabinCleans.get(id);
      const at = this.stallPos.get(e.stallId);
      // the charge arm is still: latched, or home with no mate coming (a mate starts only on a parked, charging
      // car — armSessionInput). Still means its base and its head too (armGate.armState). cleanGate.chargeArmFacts.
      const beside = chargeArmFacts(this.armGate.armState(e.stallId), {
        charging: e.vstatus === "charging", parked: this.serviceWindow(e) !== null,
        chargerFaulted: this.twinChargerFaulted.has(e.stallId),
      });
      // an item the arm found in this car's cabin (0814): it stands still until an attendant secures it. The twin's
      // end time counts the wait, so the arm's own work is paced to the end less what is left of the stop.
      const stop = nowMs ? stopFor(this.foundItems, id, nowMs) : null;
      const heldS = stop ? stop.remainingS : 0;
      cleans.push({
        stallId: e.stallId,
        stallType: this.stallTypes.get(e.stallId),
        vehicleId: id,
        active: !!c && c.stall === e.stallId && c.placedHere && this.onStallPose(e),
        endsInS: c?.endsMs != null && nowMs ? (c.endsMs - nowMs) / 1000 - heldS : null,
        heldS,
        toward: at ? towardFor(at.x) : 1,
        model: this.vehicleModels.get(id) ?? null,
        ...beside,
      });
    }
    this.cleanGate.step(simDt, cleans);

    // THE WASH MACHINES. A seat is ACTIVE when the twin has this car washing or detailing,
    // still places it in this bay, and the car stands on the bay's pose. The end time is the
    // twin's (0762); an older backend publishes none and the machine runs at nominal pace.
    const washes: WashBayInput[] = [];
    for (const [id, e] of this.entries) {
      if (!e.stallId || e.lane !== "wash") continue;
      const seat = this.baySeats.get(id);
      const seated = e.vstatus === "washing" || e.vstatus === "detailing";
      const here = !seat?.stall || seat.stall === e.stallId;
      washes.push({
        bayId: e.stallId,
        vehicleId: id,
        active: seated && here && this.onStallPose(e),
        interior: e.vstatus === "detailing",
        // the machine plays this vehicle's own program: the model the yard draws the car as (washProgram.ts)
        model: vehicleModelKey(id),
        endsInS: seat?.endsMs != null && nowMs ? (seat.endsMs - nowMs) / 1000 : null,
        sinceS: seat?.sinceMs != null && nowMs ? (nowMs - seat.sinceMs) / 1000 : null,
      });
    }
    this.washGate.step(simDt, washes);

    // THE TIRE MACHINES (otto-q-core 0842). A service-bay seat is ACTIVE as a wash seat is: the twin has the car in its
    // service bay, still places it in this bay, and the car stands on the bay's pose. The seat's work (0843) says whether
    // it is a tire job and which; a seat for other work leaves the machine at home.
    const tires: TireBayInput[] = [];
    for (const [id, e] of this.entries) {
      if (!e.stallId || e.lane !== "service") continue;
      const seat = this.baySeats.get(id);
      const here = !seat?.stall || seat.stall === e.stallId;
      tires.push({
        bayId: e.stallId,
        vehicleId: id,
        active: e.vstatus === "maintenance" && here && this.onStallPose(e),
        job: tireJobFor(seat?.work ?? null),
        model: vehicleModelKey(id),
        // the wall cells the job uses: the car's own set's, as OTTO-Q says the bay's walls hold them (0864)
        plan: this.wheelWalls ? planFor(this.wheelWalls.get(e.stallId) ?? null, id) : null,
        endsInS: seat?.endsMs != null && nowMs ? (seat.endsMs - nowMs) / 1000 : null,
        sinceS: seat?.sinceMs != null && nowMs ? (nowMs - seat.sinceMs) / 1000 : null,
        brakes: seat?.brakes ?? false,
      });
    }
    this.tireGate.step(simDt, tires);
    liftStore.sync(this.tireGate.lifts());
    doorStore.syncFlanks([
      ...this.cleanGate.doorsByDoor(),
      ...this.washGate.doors().map(([id, f]) => [id, f, f] as [string, number, number]),
    ]);
  }

  /** The car stands on its stall pose to the centimetre — see CLEAN_POSE_EPS. */
  private onStallPose(e: Entry): boolean {
    if (!this.physicallyParked(e)) return false;
    const p = e.stallId ? this.stallPos.get(e.stallId) : undefined;
    if (!p) return false;
    if (Math.hypot(e.car.x - p.x, e.car.y - p.y) > CLEAN_POSE_EPS) return false;
    return Math.abs(wrapAngle(e.car.heading - e.stallHeading)) <= CLEAN_HEADING_EPS;
  }

  /** Live view of what OTTO-Q has asked for — for the operator's decision trace. */
  get commandedAssignments(): { vehicle_id: string; stall_id: string; arrived: boolean }[] {
    return [...this.commanded.entries()].map(([vehicle_id, c]) => ({
      vehicle_id, stall_id: c.renderStallId, arrived: c.arrived,
    }));
  }

  /** Drop every outstanding assignment — called when the run changes. */
  private clearCommands() {
    this.commanded.clear();
    this.motionOutcomes = [];
  }

  /** Freeze/unfreeze on-screen motion. Dropping `last` on resume means the first
   *  frame back re-seeds the clock instead of applying one giant catch-up dt —
   *  without it the whole depot would lurch forward by the length of the pause. */
  setPaused(v: boolean) {
    if (this.paused === v) return;
    this.paused = v;
    if (!v) this.last = null;
  }

  /** On-screen speed multiplier, mirrored from the backend playback contract
   *  (snapshot.run.speed_x). 1 = true 1:1 — a car crosses the yard at 8.6 mph, a
   *  charge session takes as long as a charge session — and at N x the cars move N
   *  times faster, exactly like everything else in the depot. Capped at
   *  MAX_VIEW_MULT, the backend's own playback ceiling. */
  private viewMult = 1;
  setViewMult(v: number) {
    const next = Math.max(1, Math.min(MAX_VIEW_MULT, Number.isFinite(v) ? v : 1));
    if (this.viewMult === next) return;
    this.viewMult = next;
    this.last = null; // re-seed so the change never applies one giant catch-up dt
  }

  /**
   * The speed the yard plays at now (1 to MAX_VIEW_MULT): the run's own speed_x, as setViewMult took it.
   *
   * For anything DRAWN whose rate is a rate of the world: a servo's travel limit, a brush's turns. Chase,
   * 2026-11-11: "robots and vehicles and all aspects of the yard reflect real timing of the speed selected ... if 3x
   * is selected, robots, cars, etc should move that quickly." The cars and the robots' cycles already run on the sim
   * clock. A drawn rate that counted real seconds did not, and fell behind the clock above about 4x.
   */
  playbackSpeed(): number {
    return this.viewMult;
  }

  // ─── T4 RENDER CONTRACT: OTTO-Q's timed legs pace the motion ────────────────
  /** Active TRAVEL legs from the last snapshot, keyed by vehicle id. */
  private legs = new Map<string, TwinLeg>();
  /** DWELL (non-travel) legs from the last snapshot, keyed by vehicle id, with
   *  their windows already parsed to numbers.
   *
   *  A dwell leg is what HAPPENS at a stall — charge, wash, service — and it is
   *  the ONLY place the wire carries a service window. Every one of them used to
   *  be discarded ("if (l.kind !== 'travel') continue"), so flush() had nothing
   *  to publish and hardcoded serviceStartTime/serviceDuration to null. That is
   *  precisely why the OTTO-CHARGE ARMS never moved: ChargingArm's frame loop
   *  requires both fields before it will call phaseAt(), so the phase stayed at
   *  its 'stowed' initialiser for the whole run. The arms were mounted on the
   *  right stalls and matched to the right cars — they simply had no clock. */
  private dwells = new Map<string, DwellWindow[]>();
  /** Depot-local UTC offset for the current snapshot's sim clock. */
  private tzOffsetMs = 0;
  /** Last whole second pushed into the React store — see publishSimClock(). */
  private lastPublishedTod = -1;
  /** Sim clock (ms) carried by the last snapshot, and the performance.now() at
   *  which it arrived. simNow() extrapolates between snapshots off the WALL clock,
   *  so motion keeps running — correctly — when the feed stalls or is unplugged.
   *  That is the whole point: the poll becomes a correction channel, not the driver. */
  private simAnchorClock = 0;
  private simAnchorAt = 0;
  private simSpeedX = 1;

  /** #173 (D) — CONTRACT COVERAGE. Only the renderer knows how many cars are
   *  physically taxiing, so only it can close this ratio. `paced` counts cars whose
   *  motion is actually governed by an OTTO-Q leg; `taxiing` counts every car in
   *  motion. Anything in the gap is the renderer moving a car the contract never
   *  described — the exact thing T3/T4 exist to eliminate. It measured 0/22 when
   *  first surfaced; without this number that was invisible. */
  coverage(): { taxiing: number; paced: number; ratio: number; legs: number } {
    let taxiing = 0, paced = 0;
    for (const e of this.entries.values()) {
      if (!e.tracker) continue;
      taxiing++;
      if (e.tracker.vCap != null || this.legs.has(e.id)) paced++;
    }
    return { taxiing, paced, ratio: taxiing ? paced / taxiing : 1, legs: this.legs.size };
  }

  /** Current sim time in ms, extrapolated from the last snapshot. */
  private simNow(): number {
    if (!this.simAnchorClock) return 0;
    return this.simAnchorClock + (performance.now() - this.simAnchorAt) * this.simSpeedX;
  }

  /**
   * The live depot clock in SECONDS SINCE LOCAL MIDNIGHT, or null when no
   * snapshot has anchored it yet.
   *
   * This is the imperative channel — same pattern as poseStore. Consumers that
   * need per-frame resolution (the OTTO-CHARGE ARM) read it here and get a
   * fresh value every frame with no React work; publishSimClock() separately
   * pushes a 1 Hz copy into the store for the HH:MM readout and the day/night
   * lighting, which do not need 60 updates a second.
   */
  simClockTod(): number | null {
    const ms = this.simNow();
    if (!ms) return null;
    return this.toTod(ms);
  }

  /** epoch ms → seconds since depot-local midnight. */
  private toTod(ms: number): number {
    const day = 86400_000;
    return ((((ms + this.tzOffsetMs) % day) + day) % day) / 1000;
  }

  /**
   * Push the live clock into the React store, at most once per whole second.
   *
   * The clock has to reach the store or the BottomBar readout, the day/night
   * lighting and the tooltip's time-remaining all keep reading the frozen 50400
   * default. It must NOT reach it every frame: DepotScene3D subscribes to
   * simTime, so a 60 Hz write would re-render the whole 3D tree continuously.
   * One write per sim-second is plenty for an HH:MM display, and the arm never
   * reads the store at all (see simClockTod).
   */
  private publishSimClock() {
    const tod = this.simClockTod();
    if (tod === null) return;
    const whole = Math.floor(tod);
    if (whole === this.lastPublishedTod) return;
    this.lastPublishedTod = whole;
    useSimulationStore.getState().setLiveSimTime(whole);
  }

  /** Parse a dwell leg's window once, at snapshot time. Returns null when the
   *  leg carries no usable window — an unstamped or zero-length dwell is an
   *  ABSENCE, and the renderer publishes absence rather than a plausible guess. */
  private parseDwell(l: TwinLeg): DwellWindow | null {
    const startMs = Date.parse(String(l.start_sim ?? ""));
    if (!Number.isFinite(startMs)) return null;
    const endMs = Date.parse(String(l.end_sim ?? ""));
    const fromField = Number(l.duration_s);
    const durationS = Number.isFinite(fromField) && fromField > 0
      ? fromField
      : Number.isFinite(endMs) ? (endMs - startMs) / 1000 : NaN;
    if (!Number.isFinite(durationS) || durationS <= 0) return null;
    // A dwell happens AT a stall; to_stall is where the car ends up, from_stall
    // is the fallback for backends that stamp only the origin. Either way the
    // twin uuid is translated here so no consumer has to know about the mapping.
    const stall =
      (l.to_stall ? this.twinStall.get(l.to_stall) : undefined) ??
      (l.from_stall ? this.twinStall.get(l.from_stall) : undefined) ??
      null;
    return { startMs, durationS, stall, seq: Number(l.seq ?? 0) };
  }

  /**
   * IS THIS CAR PHYSICALLY IN ITS STALL, RIGHT NOW?
   *
   * The one fact the motion layer owns, and the gate on the service window (and
   * therefore on every arm mate). It is a POSE TEST, so it cannot expire:
   *
   *   · no rail and no back-out maneuver — the car is not driving anywhere; and
   *   · its body is ON the stall centre, within PARKED_POS_EPS; and
   *   · it is squared up to the stall heading, within PARKED_HEADING_EPS —
   *     the arm aims at a flank plane derived from that heading, so a car
   *     slewed across its stall is not something to reach into.
   *
   * WHY THIS AND NOT `playback === "docked"`, WHICH IS WHAT IT USED TO BE.
   * `playback` is a VISIBILITY state with a 12 s wall-clock life (DWELL_FLOOR_MS):
   * commit-and-hold flips it to "released" once the dock has been SEEN, and the
   * stability branch in reconcile then never sets it back. So a car that is still
   * charging — still sitting in the stall, still taking electrons — lost its
   * window 12 REAL seconds after docking. serviceWindow() returned null, the
   * roster published serviceStartTime: null, and both evaluations of the arm
   * cycle (ChargingArm.tsx and armGate here) computed parked=false. An arm that
   * has not already started a mate can then never start one, which is the
   * founder's #1 defect: open the cockpit on a run already in flight and EVERY
   * car on a charger is already past the floor, so no arm ever connects.
   * MEASURED live by the parent before this change: 46 samples over 45 s, zero
   * arms in any phase but 'stowed', against 6 active twin charge sessions.
   *
   * STRICTLY STRONGER THAN THE THING IT REPLACES, which is the property that
   * matters. Taxiing ⇒ `tracker !== null` ⇒ false, so the invariant "an arm never
   * reaches into a stall a car is still driving toward" is not merely preserved,
   * it is now enforced by the car's actual pose rather than by a state word. A
   * car tracker-nulled AWAY from its stall (departure-stagger wait, tow freeze,
   * mid-lane residue) also fails the pose test, where the old gate could hold a
   * stale "docked".
   *
   * TOTAL + FAIL-SAFE: unknown stall id, no stall in the layout, unfinished
   * layout fetch → false → no window → no mate.
   */
  private physicallyParked(e: Entry): boolean {
    if (!e.stallId || e.tracker !== null || e.reverse !== null) return false;
    const p = this.stallPos.get(e.stallId);
    if (!p) return false;
    if (Math.hypot(e.car.x - p.x, e.car.y - p.y) > PARKED_POS_EPS) return false;
    return Math.abs(wrapAngle(e.car.heading - e.stallHeading)) <= PARKED_HEADING_EPS;
  }

  /**
   * The service window to publish for a PARKED car, in the renderer's
   * seconds-of-day frame — or null when OTTO-Q sent none.
   *
   * TWO deliberate decisions:
   *
   *  • Only a car that is PHYSICALLY PARKED gets a window — see
   *    physicallyParked() above for what that means and why it is a pose test.
   *    The backend opens a charge session on its own tick, which can be well
   *    before the renderer has finished driving the car in (commit-and-hold).
   *    An arm that mates into an
   *    empty stall is exactly the invented picture this renderer must not draw,
   *    so the cycle is anchored to the dock instant when the backend's start is
   *    already in the past. The DURATION stays OTTO-Q's; only the start is
   *    clamped forward, and "when the car physically arrived" is the one fact
   *    the motion layer owns.
   *
   *  • UNITS. PHASE_SECONDS in armStateMachine are REAL robot seconds, and this
   *    window is in SIM seconds — the same domain, because a sim second IS a
   *    second of depot world time. At 3x an 18.5 s mate plays in ~6 wall
   *    seconds, in step with the car that just parked. Feeding the arm WALL
   *    seconds instead would mate it at playback speed while the depot moved at
   *    sim speed.
   *
   *    The arm is paced against simNow(), which is the same clock contractPace
   *    uses to hold the CARS to their leg deadlines. While motion was capped at 3x
   *    and play went to 8x, the arm and the cars fell behind the clock together,
   *    by the same factor; the cap now follows playback (MAX_VIEW_MULT), so they
   *    no longer do. Had the divergence come back, it would belong to the motion
   *    multiplier, not to the arm — never give the arm its own private rate.
   */
  private serviceWindow(e: Entry): { start: number; duration: number } | null {
    // A window is a SERVICE-lane fact. Staging/gate keep publishing null exactly
    // as before (the old `playback === "docked"` gate implied this, because
    // "docked" is only ever set for a service lane).
    if (!isServiceLane(e.lane)) return null;
    if (!this.physicallyParked(e) || e.dwellStartMs == null) return null;
    const list = this.dwells.get(e.id);
    if (!list?.length || this.simAnchorClock === 0) return null;
    const now = this.simNow();
    let best: DwellWindow | null = null;
    let bestRank = -1;
    for (const w of list) {
      // A leg that names a DIFFERENT stall is a different service step in the
      // visit, not this dock — never borrow its clock.
      if (w.stall && w.stall !== e.stallId) continue;
      // A window that actually contains the sim clock beats one that merely
      // names the right stall, which beats an unstalled leg.
      const rank = (now >= w.startMs && now < w.startMs + w.durationS * 1000 ? 4 : 0) +
                   (w.stall ? 2 : 0);
      if (rank > bestRank || (rank === bestRank && best !== null && w.seq > best.seq)) {
        best = w;
        bestRank = rank;
      }
    }
    if (!best) return null;
    // Anchor to the later of OTTO-Q's start and the moment the car actually
    // docked, both expressed as sim instants so the comparison is in one domain.
    const dockedAtSim = this.simAnchorClock + (e.dwellStartMs - this.simAnchorAt) * this.simSpeedX;
    return {
      start: this.toTod(Math.max(best.startMs, dockedAtSim)),
      duration: best.durationS,
    };
  }

  /** Speed ceiling (u/s) that lands this car at its leg's planned_end_sim.
   *  Returns undefined when there is no contract to honour, when the leg is already
   *  due (let it run flat out to catch up), or when the numbers are not finite —
   *  in every one of those cases the car falls back to pre-T4 behaviour. */
  private contractPace(id: string, rail: Rail): number | undefined {
    const leg = this.legs.get(id);
    if (!leg || this.simAnchorClock === 0) return undefined;
    const endMs = Date.parse(leg.end_sim);
    if (!Number.isFinite(endMs)) return undefined;
    const remainingSec = (endMs - this.simNow()) / 1000;
    if (!(remainingSec > 0.5)) return undefined;      // due or overdue → uncapped
    const remainingArc = Math.max(0, rail.total - rail.s);
    if (remainingArc <= 0.5) return undefined;
    // THE DEADLINE IS SIM TIME; THE CAR MOVES IN MOTION TIME. They are the same
    // clock only while speed_x is inside setViewMult's window (1..MAX_VIEW_MULT, and
    // until 2026-09-22 that was 1..3x, which is how this was found: on the live run
    // the sim clock outran the cars by 8 / 3 = 2.67 and dividing arc by remaining
    // SIM seconds set a ceiling 2.67x too low). The car has (remaining sim s) x
    // viewMult / speed_x of its own motion seconds left; that is what the ceiling
    // must be computed against, whatever the window is.
    const motionSec = remainingSec * (this.viewMult / this.simSpeedX);
    const v = remainingArc / motionSec;
    if (!Number.isFinite(v) || v <= 0) return undefined;
    // …and never below a walking pace. Replaying that run, 23% of paced car-polls
    // were held under 3 u/s and some under 0.1 u/s — a car creeping its last metre
    // into a stall over twenty seconds because the twin re-planned its leg every
    // tick. A contract is served by arriving; a car that has to wait can wait
    // where it is going.
    return Math.max(MIN_PACE, v);
  }

  start() {
    if (this.rafId !== null || this.intervalId !== null) return;
    this.last = null;
    this.rafId = requestAnimationFrame(this.loop);
    // Fallback driver: browsers PAUSE requestAnimationFrame for hidden/background
    // tabs, which would freeze the depot. A setInterval keeps motion advancing
    // regardless; dt comes from real timestamps so both paths agree and a depot
    // in a background tab (or a headless preview) still moves.
    this.intervalId = setInterval(() => this.step(performance.now()), 33);
  }
  stop() {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    if (this.intervalId !== null) clearInterval(this.intervalId);
    this.rafId = null;
    this.intervalId = null;
  }
  clear() {
    this.stop();
    this.entries.clear();
    this.hallDoors = "held_open";
    this.ledger.clear();
    this.clearCommands();
    poseStore.clear();
    this.lastRosterKey = "";
    this.primed = false;
    // Drop the twin→renderer stall mapping too. The bridge re-fetches the
    // layout on every re-entry (expectLayout → setTwinStallMap), so keeping the
    // old map only creates the chance of resolving a stall id against a layout
    // that is no longer on screen.
    this.twinStall.clear();
    this.stallWaits.clear();
    this.layoutSettled = true;
    this.pendingSnap = null;
    this.runId = null;
    this.departQueue = [];
    this.locks = new RailLocks();
    this.legs.clear();
    this.dwells.clear();
    this.simAnchorClock = 0;
    this.lastPublishedTod = -1;
    // arms belong to the scene, not to the process: leaving twin mode must not
    // leave a stall holding a car that no longer exists.
    this.armGate.clear();
    this.cleanGate.clear();
    this.cabinCleans.clear();
    this.vehicleModels.clear();
    this.foundItems = [];
    this.washGate.clear();
    this.tireGate.clear();
    liftStore.clear();
    this.baySeats.clear();
    this.wheelWalls = null;
    doorStore.clear();
    this.armSimMs = null;
    this.armRefusals = 0;
    this.stallTypes.clear();
    this.stallPos.clear();
    this.twinChargerFaulted.clear();
    this.twinDoorStuck.clear();
    // hand the depot clock back to manual control — leaving twin mode means no
    // backend owns it any more, and a slider left disabled would be a dead UI.
    useSimulationStore.getState().releaseLiveSimTime();
    // push an empty roster so no ghost fleet lingers after leaving twin mode
    useVehicleStore.getState().setVehicles([]);
    // ...and no stale stall paint on an empty depot (gap G6): an emptied scene
    // must not keep last run's charging/occupied colors, nor its charger faults
    const depot = useDepotStore.getState();
    for (const s of depot.stalls) {
      if (s.status !== "available") depot.setStallStatus(s.id, "available");
      if (s.down) depot.setStallDown(s.id, null);
    }
  }

  /** Reset the SCENE but keep the loop running — used when the snapshot stream
   *  switches to a different sim run: the old fleet must vanish, not become a
   *  100-car ghost wave all routing to the egress at once. */
  private resetScene() {
    this.entries.clear();
    this.ledger.clear();
    this.clearCommands();
    poseStore.clear();
    this.lastRosterKey = "";
    this.primed = false;
    this.departQueue = [];
    this.locks = new RailLocks();
    // HAND THE CLOCK BACK. clear() already does this; resetScene did not, so a run that
    // ENDED left simClockLive true and simTime still advancing over a wiped depot
    // (measured: 43200 -> 43500 after a 'completed' snapshot). A clock running on an
    // empty scene is the same class of lie as a car drawn where none is — and it left
    // the manual scrub slider disabled while the depot kept getting later with nothing
    // in it. Re-anchoring below only happens for a LIVE run, so this is safe to do first.
    useSimulationStore.getState().releaseLiveSimTime();
    // T4: a run switch invalidates the contract — stale legs would otherwise pace
    // the NEW fleet against the OLD run's clock (ids never match, so a car would
    // be held to a deadline from a different world).
    this.legs.clear();
    this.dwells.clear();
    this.simAnchorClock = 0;
    this.lastPublishedTod = -1;
    // a run switch invalidates every arm session too — the stall ids survive but
    // the cars they were mated to do not.
    this.armGate.clear();
    this.twinChargerFaulted.clear();
    this.twinDoorStuck.clear();
    this.cleanGate.clear();
    this.cabinCleans.clear();
    this.vehicleModels.clear();
    this.foundItems = [];
    this.washGate.clear();
    this.tireGate.clear();
    liftStore.clear();
    this.baySeats.clear();
    this.wheelWalls = null;
    doorStore.clear();
    this.armSimMs = null;
    // clearing driver state is not enough on its own: the painted fleet and the
    // stall colors live in the stores, and an EMPTY roster produces the same
    // fingerprint as the reset lastRosterKey, so the push below would be skipped
    // and last run's cars would stay on screen. Empty both explicitly.
    useVehicleStore.getState().setVehicles([]);
    const depot = useDepotStore.getState();
    for (const s of depot.stalls) {
      if (s.status !== "available") depot.setStallStatus(s.id, "available");
      if (s.down) depot.setStallDown(s.id, null);
    }
  }

  /** Ingest the twin depot layout: map each twin stall uuid to the renderer's
   *  stall id by TYPE + the code's trailing number (e.g. twin 'NASH-L2-STALL-26'
   *  type 'l2' → renderer 'L2-26').
   *
   *  ⚠️ KNOWN DEFECT, pinned by a test and NOT fixed here. This block used to claim
   *  unmappable stalls "simply fall back to zone-based assignment". THEY DO NOT.
   *  The single-group branch preserves the trailing number across the retired 21..25
   *  gap, so twin L2-31..35 map to renderer ids L2-31..L2-35 that the scene never
   *  draws — and because the map holds a truthy string, the not-mapped refusal never
   *  fires. Five charging cars resolve to stalls that do not exist on screen.
   *  Left unfixed deliberately: the repair changes WHICH stall those five cars are
   *  drawn in, which moves ratcheted motion samples in another stream's work. It is
   *  pinned so it cannot be forgotten, not excused.
   *
   *  STALL-NAME COLLAPSE (fixed here). The old mapping kept ONLY the trailing
   *  digits — /(\d+)\s*$/ — which is fine for a type whose codes are one flat
   *  run, and catastrophic for one that is not. The twin's staging stalls are
   *  named per GROUP: NASH-STG-{B,E,I,N,S,W}001..019, six groups of nineteen.
   *  All six collapsed onto renderer STAGE-01..19 — a single 19-slot column in
   *  the WEST PERIMETER CARPORT — so ~100 distinct twin staging stalls resolved
   *  to 19 renderer stalls, and every staging vehicle in the run was aimed at
   *  the perimeter. The group letter is part of the stall's identity and has to
   *  survive the mapping. */
  setTwinStallMap(stalls: { id: string; code: string; type: string; x?: number | null; y?: number | null }[]) {
    const prefix: Record<string, string> = {
      dcfc: "DCFC", l2: "L2", wash_bay: "WASH", service_bay: "SVC", staging: "STAGE",
    };
    this.twinStall.clear();
    // THE CHARGER BUILD (chargerBuild.ts): draw the chargers this layout has, before a
    // single stall is mapped, because the mapping reads the renderer's stalls.
    this.adoptChargerBuild(stalls);

    // ── BY POSITION (charger stalls by column and rank, below) ──────────────────
    // The layout endpoint serves each stall's relative_x / relative_y, and those
    // were written FROM this renderer's site plan (buildLayoutSeed.mjs; the lock-in
    // test holds seed, database and renderer to one depot). So a twin stall's
    // renderer twin is simply the renderer stall of the same type standing where it
    // stands — no reading of codes required.
    //
    // THE CODE MAPPING BELOW GOT STAGING WRONG FOR EVERY STALL, and it is why this
    // exists. It packs staging codes in (group letter, index) order — B, E, I, N, S,
    // W — while the renderer numbers its runs W, E, S1, S2, S3, N1, TW, TE. Measured
    // against the committed seed on the 2026-09-22 live layout: 113 of 113 staging
    // stalls were drawn at a different run slot than the twin declares. The twin's
    // temp block (B = TW) was drawn on the WEST perimeter and its west perimeter (W)
    // in the temp block, so every staging decision OTTO-Q made was drawn in the wrong
    // corner of the lot, and every car was driven there.
    const kindOf: Record<string, string> = {
      dcfc: "dcfc", l2: "l2", wash_bay: "wash", service_bay: "service", staging: "staging",
    };
    const renderer = useDepotStore.getState().stalls;
    const byPosition = new Set<string>();
    const claimed = new Set<string>();

    // ── CHARGER STALLS: BY COLUMN AND RANK ─────────────────────────────────────
    // The charger rows were re-pitched on 2026-09-28 when the stalls went to 60°
    // (sitePlan.chargingStalls: DCFC 16 -> 14u, L2 10.6 / 11 -> 8.4u), and migration
    // 0561 moves the database rows to match. Until it has run — or if the renderer
    // ships first — a twin charger stall stands in the right COLUMN at the wrong row,
    // and nearest-position is then WORSE than no answer: an old L2 row 117.7 lies
    // 1.8u from new row 119.5, one rank further south, so it would pair a stall with
    // its neighbour and strand another. Columns never move, and a column keeps its
    // north-to-south order through any re-pitch, so a charger stall is the renderer
    // stall of its type, in its column, at its rank. Where the two worlds agree on
    // position this is the same answer position gives; it is used wherever a column
    // holds the same number of stalls in both worlds, and position decides otherwise.
    for (const kind of ["dcfc", "l2"] as const) {
      const twinCols = new Map<number, { id: string; y: number }[]>();
      for (const s of stalls) {
        if (kindOf[s.type] !== kind || typeof s.x !== "number" || typeof s.y !== "number") continue;
        if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
        const p = planFromDbFeet(s.x, s.y);
        const col = renderer.find((r) => r.type === kind && Math.abs(r.position.x - p.x) <= POSITION_MATCH_U);
        if (!col) continue;
        const list = twinCols.get(col.position.x) ?? [];
        list.push({ id: s.id, y: p.y });
        twinCols.set(col.position.x, list);
      }
      for (const [x, tw] of twinCols) {
        const rs = renderer.filter((r) => r.type === kind && r.position.x === x).sort((a, b) => a.position.y - b.position.y);
        if (rs.length !== tw.length) continue;
        tw.sort((a, b) => a.y - b.y);
        tw.forEach((t, i) => {
          this.twinStall.set(t.id, rs[i].id);
          byPosition.add(t.id);
          claimed.add(rs[i].id);
        });
      }
    }

    // ── EVERYTHING ELSE: BY POSITION ───────────────────────────────────────────
    const pairs: { twin: string; rid: string; d: number }[] = [];
    for (const s of stalls) {
      const kind = kindOf[s.type];
      if (!kind || byPosition.has(s.id) || typeof s.x !== "number" || typeof s.y !== "number") continue;
      if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
      const p = planFromDbFeet(s.x, s.y);
      for (const r of renderer) {
        if (r.type !== kind || claimed.has(r.id)) continue;
        const d = Math.hypot(r.position.x - p.x, r.position.y - p.y);
        if (d <= POSITION_MATCH_U) pairs.push({ twin: s.id, rid: r.id, d });
      }
    }
    pairs.sort((a, b) => a.d - b.d);
    for (const pr of pairs) {
      if (byPosition.has(pr.twin) || claimed.has(pr.rid)) continue;
      this.twinStall.set(pr.twin, pr.rid);
      byPosition.add(pr.twin);
      claimed.add(pr.rid);
    }

    // ── BY CODE, for whatever position could not place ─────────────────────────
    // (a layout without coordinates — the committed fixtures — or a stall the scene
    // does not draw). A renderer stall already claimed by position is never handed
    // out a second time.
    // split each code into its GROUP (everything up to the trailing number) and
    // its index, and bucket by renderer prefix
    const byPrefix = new Map<string, { id: string; group: string; n: number }[]>();
    for (const s of stalls) {
      if (byPosition.has(s.id)) continue;
      const p = prefix[s.type];
      const m = /^(.*?)(\d+)\s*$/.exec(s.code ?? "");
      if (!p || !m) continue;
      const row = { id: s.id, group: m[1], n: parseInt(m[2], 10) };
      const list = byPrefix.get(p);
      if (list) list.push(row);
      else byPrefix.set(p, [row]);
    }
    for (const [p, list] of byPrefix) {
      const groups = new Set(list.map((r) => r.group));
      if (groups.size <= 1) {
        // ONE flat run (DCFC, L2, the bays, and any staging layout that does not
        // use group codes): keep the number-preserving map, so twin
        // 'NASH-DCFC-STALL-07' stays renderer 'DCFC-07' and a gap in the twin's
        // numbering does not silently renumber every stall after it.
        for (const r of list) {
          const rid = `${p}-${this.pad(r.n)}`;
          if (!claimed.has(rid)) this.twinStall.set(r.id, rid);
        }
        continue;
      }
      // MULTIPLE GROUPS: pack them into disjoint blocks — group order, then
      // index. The result is a stable RENAMING (a twin staging code carries no
      // renderer geometry, so there is nothing to preserve beyond identity) and
      // it is collision-free by construction, which is the one guarantee the
      // trailing-digits regex broke.
      const sorted = [...list].sort((a, b) =>
        a.group < b.group ? -1 : a.group > b.group ? 1 : a.n - b.n);
      let slot = 0;
      for (const r of sorted) {
        const rid = `${p}-${this.pad(++slot)}`;
        if (!claimed.has(rid)) this.twinStall.set(r.id, rid);
      }
    }
    this.settleLayout();
  }

  /**
   * Switch the renderer to the charger build a twin layout's census describes: 10 fast
   * and 30 standard chargers as built, 20 and 15 after the 20-post build-out (otto-q-core
   * 0759), 30 and 0 once canopy C is re-striped too (0763). The depot's stalls are
   * regenerated and the layout's footprints rebuilt. A census that is none of them (a
   * test's partial layout, a build the renderer has no layout for) changes nothing: the
   * renderer must not guess one. Returns true when the build changed.
   *
   * Two callers, one answer: setTwinStallMap, with a run's layout, and the scene bridge
   * with NO run (useTwinSceneBridge), so the idle twin draws the depot the twin has. It
   * used to be called only with a run, and from 0763 (2026-10-22 CT) to 2026-11-02 the idle
   * twin drew canopies B and C as the 30 standard chargers the depot no longer had: no
   * charge arm and no cleaning arm on 20 of its 30 posts until someone started a run.
   */
  adoptChargerBuild(stalls: readonly { type: string }[]): boolean {
    const census = { dcfc: 0, l2: 0 };
    for (const s of stalls) {
      if (s.type === "dcfc") census.dcfc++;
      else if (s.type === "l2") census.l2++;
    }
    const build = chargerBuildFor(census);
    if (!build || !setChargerBuild(build)) return false;
    const d = useDepotStore.getState();
    const spec = CHARGER_BUILDS[build];
    d.regenerateStalls(spec.dcfc, spec.l2, d.washBayCount, d.stagingCount, d.serviceBayCount);
    layoutBoxes();
    return true;
  }

  /** The renderer stall a twin stall is drawn as (setTwinStallMap), or undefined
   *  before a layout has mapped it. The one answer the 2D overlays should use, so a
   *  glow lands on the stall the car is driven to. */
  rendererStallFor(twinStallId: string): string | undefined {
    return this.twinStall.get(twinStallId);
  }

  /** Renderer stall ids are zero-padded to two digits and run past 99 unpadded
   *  (STAGE-09 … STAGE-113) — mirrors sitePlan's own id generation. */
  private pad(n: number): string {
    return String(n).padStart(2, "0");
  }

  /** Whether a car waits for its own stall (see ownStall). The page that wants it turns it on, and off again when it leaves. */
  waitForOwnStall(on: boolean) {
    this.ownStall = on;
    this.stallWaits.clear();
  }

  /** Bridge calls this when a run activates: buffer snapshots until the layout
   *  fetch settles (setTwinStallMap on success, layoutFailed on error). */
  expectLayout() {
    this.layoutSettled = false;
  }
  layoutFailed() {
    this.settleLayout(); // zone-based fallback still works
  }
  private settleLayout() {
    this.layoutSettled = true;
    if (this.pendingSnap) {
      const s = this.pendingSnap;
      this.pendingSnap = null;
      this.reconcile(s);
    }
  }

  private createEntry(id: string, pose: { x: number; y: number; heading: number }, lane: Lane | "gate", vstatus: VehicleStatus, oem: string, soc: number): Entry {
    return {
      id,
      car: new KinematicCar(pose, DEFAULT_CAR_PARAMS),
      tracker: null, reverse: null, dest: null,
      lane, stallId: null, stallHeading: pose.heading, vstatus, oem, soc,
      avId: "", make: "",
      holdFor: 0, departFor: 0,
      playback: "released", dwellStartMs: null,
    };
  }

  /** the visible-dwell floor has elapsed since this car docked */
  private floorMet(e: Entry): boolean {
    return e.dwellStartMs != null && performance.now() - e.dwellStartMs >= DWELL_FLOOR_MS;
  }
  /** the hard cap has elapsed (release even if the twin never moved it) */
  private dwellCapped(e: Entry): boolean {
    return e.dwellStartMs != null && performance.now() - e.dwellStartMs >= DWELL_CAP_MS;
  }

  /** Build a rail to a stall (charger columns get a MOUTH key so only one car
   *  docks/undocks in a column throat at a time). `opening` is the way the car
   *  points now: the rail starts that way (RailFlow.startOnHeading). */
  private railTo(from: { x: number; y: number }, lane: Lane, stall: { x: number; y: number }, facing: number, lead: Pt[] = [], heading?: number, merge = false, opening?: number): Rail {
    const pts = dedupe([...lead, ...this.routeToStall(from, lane, stall, facing, heading)]);
    // A TEMP-AISLE MOUTH LOCK WAS TRIED HERE AND IS DELIBERATELY ABSENT. TW and TE
    // face each other across a 15.5 u aisle while the car is 9.8 u long, so
    // a car squaring up to pull in necessarily lies across both lane bodies. Giving the
    // two columns a shared mouth key — the mechanism the charger columns use — changed
    // the fixture by NOTHING (116 pair-samples before and after), because the conflict
    // is not two cars staging at once: it is a staging car against THROUGH traffic
    // running up TEMP_LANE_X to the N1 row, which is not bound for a temp stall and so
    // would never hold the key. Shortening the approach does not help either (measured
    // at 9/8/7/6.5/6 u: 116/116/117/118/119). Closing it needs aisle occupancy, not a
    // terminal-stretch lock; that is named in the fixture's ratchet comment as the
    // remaining work rather than papered over with a constraint that measures zero.
    const mouth = lane === "dcfc" || lane === "l2" ? `${lane}:${Math.round(stall.x)}` : null;
    const rail = buildRail(opening === undefined ? pts : startOnHeading(pts, opening), this.graph.nodes.values(), mouth, this.stopFor);
    // where the car joins the road is a fact about the ROUTE, not about the arc that
    // opens it: gap acceptance looks at the lane at that join point
    if (merge) rail.merge = mergeOf(pts, this.graph);
    return rail;
  }

  /** If `pose` sits inside a pull-through wash/service bay, return the FORWARD
   *  pull-out-the-rear lead segment + the rear-apron point to route onward from.
   *  A serviced car thus leaves out the REAR (north) and rides the one-way apron
   *  EAST — it never reverses south out the bay front, and never heads west
   *  toward the fenced BESS yard. Returns null when the car isn't in a bay. */
  private bayExit(pose: { x: number; y: number }): { lead: Pt[]; start: { x: number; y: number }; heading: number } | null {
    const inBay = pose.y > 30 && pose.y < 54 && pose.x > 108 && pose.x < 216;
    if (!inBay) return null;
    // The pull-through ends ON the apron's eastbound drive line, and the route on
    // leaves it facing east. It used to end on the apron's CENTRELINE (REAR_LANE_Y)
    // and route from there by the nearest node: the drive line is a lane offset
    // SOUTH of the centreline, so every bay exit drove 3.2u past its lane, then cut
    // back south-east onto it inside a few units — a turn no fillet could round
    // (motionAudit, chase1006: the rear apron at y 20 was a pivot hot spot behind
    // every bay, 14-26 events per 10u bin).
    const start = { x: pose.x, y: REAR_LANE_Y + this.graph.offsetAt({ x: pose.x, y: REAR_LANE_Y }, 0) };
    return { lead: [{ x: pose.x, y: pose.y }, start], start, heading: 0 };
  }

  /** The stall a body is physically sitting on (centre within PARKED_POS_EPS), by
   *  POSITION — so it answers correctly for a car whose claim has already moved on
   *  (startDeparture nulls stallId before routing) and for one whose claim never
   *  matched where it is drawn. */
  private stallUnder(p: { x: number; y: number }): { id: string; type: string; x: number; y: number } | null {
    for (const [id, sp] of this.stallPos) {
      if (Math.abs(p.x - sp.x) > PARKED_POS_EPS || Math.abs(p.y - sp.y) > PARKED_POS_EPS) continue;
      if (Math.hypot(p.x - sp.x, p.y - sp.y) <= PARKED_POS_EPS) {
        return { id, type: this.stallTypes.get(id) ?? "", x: sp.x, y: sp.y };
      }
    }
    return null;
  }

  /** Route from `start` to `to`: joining the lane ahead of the nose when the car's
   *  heading is known, else the plain nearest-node route. */
  private routeFrom(start: { x: number; y: number }, heading: number | undefined, to: Pt): Pt[] {
    return heading === undefined ? this.graph.route(start, to) : this.graph.routeFacing(start, heading, to);
  }

  /** Rebuild the rail toward the entry's current destination. Normally routes
   *  from the car's ACTUAL pose; pass `lead` to prepend a short FORWARD stub and
   *  move the routing origin to its last point (the reverse-course fix: the car
   *  eases forward along the stub, then the graph route picks up ahead of it).
   *  `facing` joins the lane ahead of the car's nose instead of the nearest node
   *  — for a car that is already pointing along a road (the cusp of a back-out,
   *  a re-rail while moving). */
  private rebuildRail(e: Entry, lead?: Pt[], facing = false, fromRest = false, leadHeading?: number): Rail | null {
    if (!e.dest) return null;
    const hasLead = !!lead && lead.length > 0;
    const origin = hasLead ? lead![lead!.length - 1] : e.car.pose;
    const pre = hasLead ? lead! : [];
    // A lead ends wherever its last leg points; the route on from there joins the lane
    // ahead of THAT, when the caller says which way it is (leadHeading).
    const heading = hasLead ? leadHeading : facing ? e.car.heading : undefined;
    // A car leaving a stall (a bay pull-through) or finishing a back-out joins live
    // traffic from off the road: its rail waits for a gap.
    const exitLead = hasLead ? null : this.bayExit(origin);
    const merge = fromRest || !!exitLead;
    if (e.dest.kind === "egress") {
      const route = this.routeFrom(exitLead?.start ?? origin, exitLead ? exitLead.heading : heading, { x: EGRESS.x, y: EGRESS.y });
      const tail = exitLead ? [...exitLead.lead, ...route] : route;
      const pts = dedupe([...pre, ...tail]);
      const rail = buildRail(startOnHeading(pts, e.car.heading), this.graph.nodes.values(), null, this.stopFor);
      if (merge) rail.merge = mergeOf(pts, this.graph);
      return rail;
    }
    return this.railTo(origin, e.dest.lane, e.dest, e.dest.heading, pre, heading, merge, e.car.heading);
  }

  /** Is this car on the last straight into the staging or charger stall it was bound
   *  for — close enough to it, pointing the way it will park? */
  private midPullIn(e: Entry, prev: Entry["dest"]): false | "staging" | "charger" {
    if (!prev || prev.kind !== "stall") return false;
    if (Math.abs(wrapAngle(e.car.heading - prev.heading)) >= Math.PI / 6) return false;
    const dx = prev.x - e.car.x, dy = prev.y - e.car.y;
    if (prev.lane === "staging") return Math.hypot(dx, dy) <= APPROACH_BACK_U + 1 ? "staging" : false;
    // A charger car on its final straight, along the stall's own axis from the gap lane.
    // It can only back out once it is deep enough for the swing to finish on the lane
    // (the back-out's straight is not negative); nearer the lane it is still turning in,
    // and the moving re-rail takes it on.
    if (prev.lane === "l2" || prev.lane === "dcfc") {
      const offAxis = Math.abs(dy * Math.cos(prev.heading) - dx * Math.sin(prev.heading));
      if (offAxis < 1.5) return chargerBackOutStraight(e.car) >= 0 ? "charger" : false;
    }
    return false;
  }

  /**
   * The back-out a car parked in a STAGING stall makes before it drives off.
   *
   * Every staging stall is nose-in, nose AWAY from its serving aisle (parkedHeading),
   * so leaving means reversing into that aisle. The old back-out was one fixed arc
   * (11u at a 0.35 rad steer, direction taken from the sign of a route that began
   * with a straight line to the nearest graph node) and the rail after it was
   * routed from the nearest node too — which on the live run was a ring corner 47u
   * away, through the stall column. This is the manoeuvre a driver makes:
   *
   *   1. straight back EXIT_STRAIGHT with the wheels centred, until the nose is
   *      clear of the neighbours on either side;
   *   2. wheel over, and keep reversing until the car has swung EXIT_SWING toward
   *      the way it will drive off along the aisle;
   *   3. at the cusp, join the aisle lane ahead of the nose (rebuildRail `facing`).
   *
   * Which way to swing is decided by where the car is going: both swings are
   * previewed and the one whose onward route is shorter wins. Returns null when
   * the car is not parked in a staging stall.
   */
  private backOutFrom(e: Entry, dest: NonNullable<Entry["dest"]>, midPullIn: false | "staging" | "charger" = false): NonNullable<Entry["reverse"]> | null {
    const st = midPullIn ? null : this.stallUnder(e.car);
    if (midPullIn === "charger" || st?.type === "l2" || st?.type === "dcfc") return this.chargerBackOut(e);
    if (!midPullIn && (!st || st.type !== "staging")) return null;
    const h = e.car.heading;
    const nx = -Math.cos(h), ny = -Math.sin(h); // from the stall toward its aisle
    const x0 = e.car.x + nx * EXIT_STRAIGHT, y0 = e.car.y + ny * EXIT_STRAIGHT;
    const R = e.car.params.wheelbase / Math.tan(EXIT_STEER);
    let best: { len: number; sgn: number; end: { x: number; y: number }; he: number } | null = null;
    for (const sgn of [1, -1]) {
      // reversing with steer -sgn*EXIT_STEER turns the heading by +sgn per R of travel
      const he = wrapAngle(h + sgn * EXIT_SWING);
      const k = sgn / R;
      const end = { x: x0 - (Math.sin(he) - Math.sin(h)) / k, y: y0 + (Math.cos(he) - Math.cos(h)) / k };
      const pts = dest.kind === "egress"
        ? this.graph.routeFacing(end, he, { x: EGRESS.x, y: EGRESS.y })
        : this.routeToStall(end, dest.lane, dest, dest.heading, he);
      // priced as it will be DRIVEN from the cusp, not by bare length (drivenCost), and a
      // swing that would sweep the body through a parked car or a built solid is not one
      // to take while the other one is clear (swingHits)
      const len = this.drivenCost([end, ...pts.slice(1)], he)
        + (this.swingHits(e, sgn, R) ? 2 * U_TURN_COST : 0);
      if (!best || len < best.len) best = { len, sgn, end, he };
    }
    const b = best!;
    // …and it must not STOP against the far row. The temp block's columns face each
    // other across the aisle, and a cusp EXIT_STRAIGHT + 11·sin70° = 17.8u out from
    // a TW or TE stall left the tail 0.0u from the car parked opposite; the first
    // half-unit of rail then turned it in (chase1006: every overlap the founder's run
    // still had in the temp block, 10 of its 13). Where the cusp is that close, the
    // straight is cut by what it lacks, as long as the swing still clears the cars
    // either side (swingHits). This is not sizing the back-out to the aisle, which
    // was measured worse (see EXIT_STRAIGHT): it only ever SHORTENS the reverse.
    let straight = EXIT_STRAIGHT;
    let end = b.end;
    const gap = this.cuspGap(b.end, b.he);
    if (gap < CUSP_CLEAR) {
      const cut = Math.min(CUSP_SHORTEN_MAX, CUSP_CLEAR - gap);
      if (!this.swingHits(e, b.sgn, R, EXIT_STRAIGHT - cut)) {
        straight = EXIT_STRAIGHT - cut;
        end = { x: b.end.x - nx * cut, y: b.end.y - ny * cut };
      }
    }
    return {
      straight, remaining: R * EXIT_SWING, steer: -b.sgn * EXIT_STEER,
      end: { x: end.x, y: end.y, hx: Math.cos(b.he), hy: Math.sin(b.he) },
    };
  }

  /** How close a body standing at `end`, facing `he`, comes to any stall's footprint
   *  that it does not stand in (u; negative when it overlaps one). */
  private cuspGap(end: { x: number; y: number }, he: number): number {
    const body: OBox = { cx: end.x, cy: end.y, hl: CAR_BODY_LENGTH / 2, hw: CAR_BODY_WIDTH / 2, th: he };
    let gap = Infinity;
    for (const b of layoutBoxes().stalls) {
      if (Math.abs(b.cx - end.x) > 15 || Math.abs(b.cy - end.y) > 15) continue;
      gap = Math.min(gap, boxGap(body, b));
    }
    return gap;
  }

  /**
   * Would a staging back-out swinging `sgn` (backOutFrom's convention) sweep the car's
   * body through a car parked now, or through a built solid?
   *
   * The two swings differ only in which way the tail goes, and choosing the side by
   * route alone sent one into the corner of the lot: the first south-row stall (S1-1,
   * x 24) faces the west column's last stalls across the corner, and a car there bound
   * east swung its tail west into the car parked in W-22 and stood on it, held by its
   * own rear check (replayed on the founder's run, chase1006: the contact the swing-
   * choice fix first showed). Sampled every 0.5u along the planned straight and arc,
   * the drawn 9.8 x 4.0 body against each other car standing still (its own stall left
   * out) and every structure solid, with 0.2u to spare.
   */
  private swingHits(e: Entry, sgn: number, R: number, straight = EXIT_STRAIGHT): boolean {
    const h = e.car.heading;
    const bx = -Math.cos(h), by = -Math.sin(h);
    const poses: { x: number; y: number; heading: number }[] = [];
    for (let s = 1; s <= straight; s += 0.5) poses.push({ x: e.car.x + bx * s, y: e.car.y + by * s, heading: h });
    const x0 = e.car.x + bx * straight, y0 = e.car.y + by * straight;
    const k = sgn / R;
    for (let a = 0.5; a <= R * EXIT_SWING + 1e-9; a += 0.5) {
      const he = h + sgn * (a / R);
      poses.push({ x: x0 - (Math.sin(he) - Math.sin(h)) / k, y: y0 + (Math.cos(he) - Math.cos(h)) / k, heading: he });
    }
    const still: OBox[] = [];
    for (const [, o] of this.entries) {
      if (o === e || o.tracker || o.reverse) continue;
      if (Math.abs(o.car.x - e.car.x) > 30 || Math.abs(o.car.y - e.car.y) > 30) continue;
      still.push({ cx: o.car.x, cy: o.car.y, hl: CAR_BODY_LENGTH / 2, hw: CAR_BODY_WIDTH / 2, th: o.car.heading });
    }
    for (const p of poses) {
      for (const b of still) if (bodyHitsBox(p, b, -SWING_CLEAR)) return true;
      for (const b of layoutBoxes().structures) {
        if (Math.abs(b.cx - p.x) > 12 || Math.abs(b.cy - p.y) > 12) continue;
        if (bodyHitsBox(p, b, -SWING_CLEAR)) return true;
      }
    }
    return false;
  }

  /**
   * What a car pointing `heading` at `pts[0]` pays to drive this route: its length
   * as it will be driven (opened on the heading, RailFlow.startOnHeading), plus
   * U_TURN_COST for each hairpin in it, and again if its opening still cannot be
   * turned into (the car would pivot there).
   *
   * Comparing bare lengths, which is what the back-out's swing choice did, made the
   * WRONG swing the shorter one whenever it ended nearer a node: on the founder's run
   * (twinRun.chase1006.json) south-row cars were swung to face away from their
   * destination, then their route turned back on itself at the next junction or
   * started 50-110° off the car — 16 of the 217 back-outs in its first 30 minutes,
   * every one a car turning about in front of the stalls.
   */
  private drivenCost(pts: Pt[], heading: number): number {
    const opened = startOnHeading(pts, heading);
    let len = 0;
    for (let i = 1; i < opened.length; i++) len += Math.hypot(opened[i].x - opened[i - 1].x, opened[i].y - opened[i - 1].y);
    let pen = hairpins(opened) * U_TURN_COST;
    let k = 1;
    while (k < opened.length && Math.hypot(opened[k].x - opened[0].x, opened[k].y - opened[0].y) < 0.5) k++;
    if (k < opened.length) {
      const dir = Math.atan2(opened[k].y - opened[0].y, opened[k].x - opened[0].x);
      if (Math.abs(wrapAngle(dir - heading)) > OPENING_KINK) pen += U_TURN_COST;
    }
    return len + pen;
  }

  /**
   * The back-out from an ANGLED charger stall, DCFC or L2 (sitePlan.chargingStalls,
   * 2026-09-28).
   *
   * The car is parked 60° off its northbound gap lane, nose north-east or north-west
   * toward the canopy spine. It reverses straight back along the stall's axis until a
   * full-lock swing will finish on the lane's centreline, then swings until it faces
   * NORTH — the only way that lane runs — and the rail is rebuilt from there facing up
   * the lane (the same cusp every back-out uses). With the car's own minimum radius
   * (R = wheelbase / tan(EXIT_STEER) ≈ 11u) a 60° swing gains 5.5u across and 9.5u
   * down the lane, so a stall 16–16.5u off its lane backs 12.1–12.7u straight and
   * finishes 15.6–15.9u south of the stall: exactly the arc its car turned in on,
   * driven backwards. By the time the wheel goes over, the nose is ~7u behind where it
   * parked — clear of the neighbour behind it, and of the charger beside it (the
   * DCFC cabinet abeam the car's centre, the L2 post beside its front quarter), which
   * the swing never comes back to. The solve is general in the stall's bearing
   * (chargerBackOutStraight); a car square to its lane gets the quarter turn.
   */
  private chargerBackOut(e: Entry): NonNullable<Entry["reverse"]> {
    const h = e.car.heading;
    const R = e.car.params.wheelbase / Math.tan(EXIT_STEER);
    const turn = wrapAngle(NORTH - h);
    const sgn = turn >= 0 ? 1 : -1;
    const swing = Math.abs(turn);
    const nx = -Math.cos(h), ny = -Math.sin(h); // the way the car backs
    const straight = Math.max(0, chargerBackOutStraight(e.car));
    const x0 = e.car.x + nx * straight, y0 = e.car.y + ny * straight;
    // reversing with steer -sgn*EXIT_STEER turns the heading by +sgn per R of travel
    const k = sgn / R;
    const end = { x: x0 - (Math.sin(NORTH) - Math.sin(h)) / k, y: y0 + (Math.cos(NORTH) - Math.cos(h)) / k };
    // The wheel does not snap to full lock: it turns at steerRate while the car rolls
    // back at the reverse loop's cruise, so the arc effectively starts half that ramp
    // late. Measured without this, the car finished 0.83u past the lane's centreline
    // and 2.1° short of north, and its rail's first 2u then stepped it sideways. So
    // the wheel goes over that much sooner and the swing runs that much longer; `end`
    // stays the ideal finishing spot, which is what the lane is checked and claimed at.
    const rampLag = (e.car.params.maxReverseSpeed * 0.8 * (EXIT_STEER / e.car.params.steerRate)) / 2;
    const lead = Math.min(straight, rampLag);
    return {
      straight: straight - lead, remaining: R * swing + lead, steer: -sgn * EXIT_STEER,
      end: { x: end.x, y: end.y, hx: 0, hy: -1 }, charger: true,
    };
  }

  /**
   * The rail a charger car takes from the cusp of its back-out: up its gap lane's
   * CENTRELINE to the north collector, and onto the collector at a real corner.
   *
   * The centreline, because it is the line every charger car in that lane drives
   * (routeToStall's stall entries). Routed from the cusp by the graph instead, the
   * car drove the lane's right-offset line, 3.2u east — side by side with, and
   * grazing, the charger cars on the centreline (test E 0 -> 51 contacts).
   *
   * THE CORNER IS WHERE THE CENTRELINE MEETS THE COLLECTOR STREAM THE CAR TURNS INTO:
   * the eastbound drive line for a right turn, the westbound one (across the
   * eastbound) for a left, whichever gives the shorter rail. The lead used to stop
   * ONE LANE OFFSET short of the junction node — on the eastbound line — and let
   * the graph route on from there, because ending ON the node had the route drop it
   * as a duplicate and draw a 3.2u drift across ~47u of collector beside the cars
   * already in that stream (test E: 227 contacts). One offset short fixed the drift
   * and left a corner nothing could round: the nearest-node route put its first
   * vertex 0.2u from the lead's end and turned 90° there (a right turn) or ran 3.5u
   * north and turned at R ~ 2u (a left). Replayed on the founder's run
   * (twinRun.chase1006.json, motionAudit) the four gap-lane mouths on the north
   * collector were the depot's worst pivot hot spots, 28-52 events per 10u bin. Now
   * the lead ends on the drive line itself and the route on from there joins that
   * lane facing along it (routeFacing): the turn is one corner between two long
   * legs, which RailFlow rounds like any other, and no drift.
   */
  private chargerExitRail(e: Entry): Rail | null {
    const gx = gapLaneX(e.car.x);
    const lead = [{ x: e.car.x, y: e.car.y }, { x: gx, y: e.car.y - 2 }];
    let best: { rail: Rail; cost: number } | null = null;
    // eastbound (heading 0) is driven south of the centreline, westbound north of it
    for (const h of [0, Math.PI]) {
      const off = this.graph.offsetAt({ x: gx, y: NORTH_LANE_Y }, h);
      const corner = { x: gx, y: NORTH_LANE_Y + (h === 0 ? off : -off) };
      const rail = this.rebuildRail(e, [...lead, corner], false, true, h);
      // turning the wrong way and doubling back at the next junction is never the
      // short way round, however near that junction is (drivenCost)
      const cost = rail ? rail.total + hairpins(rail.pts) * U_TURN_COST : Infinity;
      if (rail && (!best || cost < best.cost)) best = { rail, cost };
    }
    return best?.rail ?? null;
  }

  /**
   * Is a charger back-out's swing still spoken for? Neighbouring angled stalls back
   * out into the same stretch of gap lane — a car finishing its back-out stops ~16u
   * south of its stall, which is where the swing of the car parked one or two stalls
   * further south passes, and the DCFC east column and the L2 west column of canopy B
   * back out into one lane (AB) from opposite sides. laneTrafficToward only sees cars DRIVING at
   * the finishing spot; this also waits for (a) a neighbour's back-out already under
   * way within reach, (b) any car standing in, or rolling through, the length of lane
   * the back-out finishes in, (c) a moving car near the finishing spot, (d) a car about
   * to join the lane there, and (e) traffic on the SOUTH COLLECTOR when the swing ends
   * in it. Only COMMITTED back-outs block — a car still waiting its turn does not, or
   * two waiting neighbours would wait on each other forever — and commitment happens
   * one car at a time within a tick, so neighbours go in turn.
   */
  private chargerBackOutBlocked(id: string, e: Entry, bodies: RailBody[]): boolean {
    const end = e.reverse?.end;
    if (!end) return false;
    const collector = this.backOutCollectorLanes(end);
    for (const b of bodies) {
      if (b.id === id) continue;
      const other = this.entries.get(b.id);
      if (other?.reverse?.committed
        && (Math.hypot(b.x - end.x, b.y - end.y) < CHARGER_BACKOUT_REACH || Math.hypot(b.x - e.car.x, b.y - e.car.y) < CHARGER_BACKOUT_REACH)) {
        return true;
      }
      if (other?.reverse) continue; // still parked in its own stall
      const along = (b.x - end.x) * end.hx + (b.y - end.y) * end.hy;
      const lat = Math.abs((b.x - end.x) * -end.hy + (b.y - end.y) * end.hx);
      if (lat < CHARGER_BACKOUT_LANE_LAT && along > -CAR_BODY_LENGTH - 2 && along < CHARGER_BACKOUT_SWEEP_AHEAD) return true;
      // (c) a car already driving somewhere near the finishing spot that is not yet IN
      // the lane — turning in off a collector, or rolling past the lane's mouth — and
      // committed to a path that will not stop for a back-out that starts after it.
      if (b.moving && Math.hypot(b.x - end.x, b.y - end.y) < CHARGER_BACKOUT_NEAR) return true;
      // (d) a car about to JOIN the lane near the finishing spot, from off the road
      // (a merge), whose merge will not look for a back-out it cannot see yet
      const m = other?.tracker?.merge;
      if (m && Math.hypot(m.x - end.x, m.y - end.y) < CHARGER_BACKOUT_NEAR && Math.hypot(b.x - m.x, b.y - m.y) < 2 * CHARGER_BACKOUT_REACH) return true;
      // (e) THE SOUTH COLLECTOR. The swing ends ~16u south of the stall with the tail a
      // half-length further on. The rows are pitched so that no stall's tail reaches
      // the collector (sitePlan.chargingStalls: the worst, the southern L2 rows, stop
      // 1.0u short of the westbound stream), but a stall that did would end with its
      // tail across the lane mouth — and collector traffic crosses the lane mouth
      // SIDEWAYS, where none of the lane-shaped tests above look. Hold for any car on the collector
      // near the mouth: standing within a car length of the tail, or moving within
      // the distance a car on it needs to see the claim published there and stop.
      if (collector.length && Math.abs(b.y - SOUTH_LANE_Y) <= COLLECTOR_HALF_WIDTH
        && Math.abs(b.x - end.x) <= (b.moving ? CHARGER_BACKOUT_COLLECTOR_SIGHT : CHARGER_BACKOUT_COLLECTOR_NEAR)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Is a NEIGHBOUR's back-out under way where this STAGING back-out would swing?
   *
   * Staging back-outs had no neighbour rule (AGENTS.md, "known open"): two cars parked
   * side by side and sent off in the same tick backed out together, and their swings
   * met. It surfaced harder once cars stopped overshooting their stalls (routeOff):
   * cars that used to be still driving past their stall when the next order came were
   * now PARKED in it, beside the neighbour leaving with them — busy_day, three E-column
   * neighbours reversing at once, +4 overlap pair-samples. A staging back-out now waits
   * while a COMMITTED back-out (staging or charger) is within STAGING_BACKOUT_REACH of
   * its car or of where it will finish. Only committed ones block, and commitment is
   * one car at a time within a tick, so neighbours go in turn and never wait on each
   * other.
   */
  private stagingBackOutBlocked(id: string, e: Entry): boolean {
    const end = e.reverse?.end;
    if (!end) return false;
    for (const [oid, o] of this.entries) {
      if (oid === id || !o.reverse?.committed) continue;
      if (Math.hypot(o.car.x - e.car.x, o.car.y - e.car.y) < STAGING_BACKOUT_REACH
        || Math.hypot(o.car.x - end.x, o.car.y - end.y) < STAGING_BACKOUT_REACH) return true;
    }
    return false;
  }

  /** The south collector's traffic lanes (plan y of each stream's centreline) that a
   *  charger back-out finishing at `end`, facing north, reaches with its tail. Empty
   *  for every back-out that finishes inside its gap lane. Each stream at its own
   *  offset: the collector is divided, and its two streams are not symmetric about
   *  the centreline (LaneGraph.DIVIDED_SPAN). */
  private backOutCollectorLanes(end: { x: number; y: number }): number[] {
    const tail = end.y + CAR_BODY_LENGTH / 2;
    const at = { x: end.x, y: SOUTH_LANE_Y };
    return [SOUTH_LANE_Y - this.graph.offsetAt(at, Math.PI), SOUTH_LANE_Y + this.graph.offsetAt(at, 0)]
      .filter((laneY) => tail > laneY - CAR_BODY_WIDTH / 2 - COLLECTOR_TAIL_MARGIN);
  }

  /** Where a COMMITTED charger back-out is published as a standing body, so traffic
   *  queues behind it instead of driving into the swing: at the spot it will finish,
   *  facing up its lane, and — when the swing ends with the tail in the south
   *  collector — across each collector stream it reaches, facing along that stream.
   *  Same id, so a waitsOn chain still resolves to the real car. The replays measure
   *  real positions, never these. */
  private backOutClaims(id: string, end: { x: number; y: number }): RailBody[] {
    const claims: RailBody[] = [{ id, x: end.x, y: end.y, heading: NORTH, moving: false, speed: 0, reversing: true, standIn: true }];
    for (const laneY of this.backOutCollectorLanes(end)) {
      // westbound runs north of the centreline (drive on the right, y down), eastbound south
      claims.push({ id, x: end.x, y: laneY, heading: laneY < SOUTH_LANE_Y ? Math.PI : 0, moving: false, speed: 0, reversing: true, standIn: true });
    }
    return claims;
  }

  /** A back-out's finishing spot as a pose. */
  private endPose(end: { x: number; y: number; hx: number; hy: number }): { x: number; y: number; heading: number } {
    return { x: end.x, y: end.y, heading: Math.atan2(end.hy, end.hx) };
  }

  /** What a STAGING back-out claims (streamClaims): the lanes its body will stand
   *  across where its straight ends — the tail at its deepest into the aisle, abreast
   *  of the stall — and where it finishes. Claiming only the finish left the straight
   *  uncovered: a west-column car's tail crosses the west avenue's southbound lane at
   *  its own stall, up to 14u from where it finishes facing north (chase1006: a
   *  southbound car drove past it there). */
  private backOutStreamClaims(id: string, e: Entry): RailBody[] {
    const rv = e.reverse!;
    const straight = Math.max(0, rv.straight ?? 0);
    const mid = { x: e.car.x - Math.cos(e.car.heading) * straight, y: e.car.y - Math.sin(e.car.heading) * straight, heading: e.car.heading };
    return [...this.streamClaims(id, mid), ...(rv.end ? this.streamClaims(id, this.endPose(rv.end)) : [])];
  }

  /**
   * Does a car that is not parked — driving, waiting at the start of its rail, backing
   * out — stand where this staging back-out will sweep? Then it waits. A back-out only
   * waited for committed NEIGHBOURING back-outs (stagingBackOutBlocked) and for traffic
   * in the lane it finishes in, so it backed into a neighbour standing at its own
   * cusp, waiting to pull out (chase1006, the S1 row: two neighbours, one at its cusp
   * and one backing out, touched). Sampled every 0.5u along the straight and the arc
   * still to go, the drawn body against each such car's, with SWING_CLEAR to spare.
   */
  private sweepOccupied(e: Entry): boolean {
    const rv = e.reverse!;
    const h = e.car.heading;
    const bx = -Math.cos(h), by = -Math.sin(h);
    const straight = Math.max(0, rv.straight ?? 0);
    const poses: { x: number; y: number; heading: number }[] = [];
    for (let s = 0.5; s <= straight + 1e-9; s += 0.5) poses.push({ x: e.car.x + bx * s, y: e.car.y + by * s, heading: h });
    if (rv.steer !== 0) {
      const R = e.car.params.wheelbase / Math.tan(Math.abs(rv.steer));
      const sgn = -Math.sign(rv.steer);
      const x0 = e.car.x + bx * straight, y0 = e.car.y + by * straight, k = sgn / R;
      for (let a = 0.5; a <= rv.remaining + 1e-9; a += 0.5) {
        const he = h + sgn * (a / R);
        poses.push({ x: x0 - (Math.sin(he) - Math.sin(h)) / k, y: y0 + (Math.cos(he) - Math.cos(h)) / k, heading: he });
      }
    }
    for (const [, o] of this.entries) {
      if (o === e || (!o.tracker && !o.reverse)) continue;
      if (Math.abs(o.car.x - e.car.x) > 30 || Math.abs(o.car.y - e.car.y) > 30) continue;
      const box: OBox = { cx: o.car.x, cy: o.car.y, hl: CAR_BODY_LENGTH / 2, hw: CAR_BODY_WIDTH / 2, th: o.car.heading };
      for (const p of poses) if (bodyHitsBox(p, box, -SWING_CLEAR)) return true;
    }
    return false;
  }

  /**
   * Where a car standing at `pose` blocks a lane it is NOT joining: for every lane
   * whose passing bodies its own body would touch, a standing body on that lane's
   * drive line, abreast of the car, facing the lane's way — so the lane's traffic
   * sees it dead ahead and queues behind it. Same id as the car (a waitsOn chain
   * still resolves to it); never measured by the replays, which see real positions.
   *
   * WHY. A staging back-out ends with the car at an angle across the aisle or
   * collector it is leaving into — a south-row car's finished body reaches 3.6u north
   * of its centre, into the south collector's eastbound stream — and RailFlow finds a
   * leader by its CENTRE lying on the follower's path. So the lane's traffic drove on
   * through the back-out, and then past the car standing at its cusp waiting to pull
   * out. Replayed on the founder's run (twinRun.chase1006.json) that was the overlap
   * a viewer saw most: back-outs and their cusps against eastbound collector traffic
   * at the S rows and the SE corner, and against aisle traffic in the temp block.
   * Charger back-outs had this already (backOutClaims), for the one place theirs can
   * reach; this is the same idea for any lane, read off the lanes themselves.
   *
   * The lane the car is about to JOIN is claimed too: the car stands with its nose in
   * it while it waits for a gap, and the lane's traffic drove through that nose
   * (merge acceptance makes the joining car wait; nothing made the lane wait for it).
   */
  private streamClaims(id: string, pose: { x: number; y: number; heading: number }): RailBody[] {
    const out: RailBody[] = [];
    const hx = Math.cos(pose.heading), hy = Math.sin(pose.heading);
    for (const line of this.driveLines) {
      if (Math.abs(line.mx - pose.x) > line.rx + CAR_BODY_LENGTH || Math.abs(line.my - pose.y) > line.ry + CAR_BODY_LENGTH) continue;
      const { a, ux, uy, L } = line;
      const cos = hx * ux + hy * uy;
      const t = (pose.x - a.x) * ux + (pose.y - a.y) * uy;
      if (t < -CAR_BODY_LENGTH / 2 || t > L + CAR_BODY_LENGTH / 2) continue;
      const lat = Math.abs((pose.x - a.x) * -uy + (pose.y - a.y) * ux);
      // how far the car's body reaches across the lane line, plus a passing body's half
      const sin = Math.abs(hx * uy - hy * ux);
      const reach = (CAR_BODY_LENGTH / 2) * sin + (CAR_BODY_WIDTH / 2) * Math.abs(cos) + CAR_BODY_WIDTH / 2 + CLAIM_MARGIN;
      if (lat >= reach) continue;
      const tc = Math.max(0, Math.min(L, t));
      out.push({ id, x: a.x + ux * tc, y: a.y + uy * tc, heading: Math.atan2(uy, ux), moving: false, speed: 0, reversing: true, standIn: true });
    }
    return out;
  }

  /** Is a car coming down one of these claimed lanes too close to stop for the claim
   *  (moving its way, within MERGE_BACK_U of the claim), or standing on the spot? */
  private claimedTrafficComing(id: string, claims: RailBody[], bodies: RailBody[]): boolean {
    for (const c of claims) {
      const cx = Math.cos(c.heading!), cy = Math.sin(c.heading!);
      for (const b of bodies) {
        if (b.id === id || !b.moving || b.heading === undefined) continue;
        const along = (b.x - c.x) * cx + (b.y - c.y) * cy;
        const lat = Math.abs((b.x - c.x) * -cy + (b.y - c.y) * cx);
        if (lat > BACKOUT_LANE_LAT || Math.cos(b.heading) * cx + Math.sin(b.heading) * cy < 0.7) continue;
        if ((b.speed ?? 0) >= 0.5 ? along > -MERGE_BACK_U && along < CAR_BODY_LENGTH : Math.abs(along) < CAR_BODY_LENGTH) return true;
      }
    }
    return false;
  }

  /** Is a moving car in the lane a back-out will finish in, at that spot or up to
   *  MERGE_BACK_U behind it, heading the way the car will then face? */
  private laneTrafficToward(id: string, end: { x: number; y: number; hx: number; hy: number }, bodies: RailBody[]): boolean {
    for (const b of bodies) {
      if (b.id === id || !b.moving || (b.speed ?? 0) < 0.5 || b.heading === undefined) continue;
      const along = (b.x - end.x) * end.hx + (b.y - end.y) * end.hy;
      const lat = Math.abs((b.x - end.x) * -end.hy + (b.y - end.y) * end.hx);
      if (lat > BACKOUT_LANE_LAT || along < -MERGE_BACK_U || along > CAR_BODY_LENGTH) continue;
      // either stream of a two-way aisle can be driving through that spot
      if (Math.abs(Math.cos(b.heading) * end.hx + Math.sin(b.heading) * end.hy) < 0.7) continue;
      if (Math.cos(b.heading) * end.hx + Math.sin(b.heading) * end.hy < 0 && along < 0) continue; // opposing, already past
      return true;
    }
    return false;
  }



  /** Point a car at a new destination: sets dest, BACKS OUT first if it is
   *  parked nose-in (>~100° from the route direction), and builds the rail —
   *  immediately, or at the reverse cusp (the rail must start from the true
   *  post-maneuver pose or the car would teleport back). */
  private assignRail(e: Entry, dest: NonNullable<Entry["dest"]>) {
    // CRITICAL: the old route is abandoned, so drop any node/mouth locks this
    // car held on it. Without this, a lock on a node the NEW route doesn't
    // traverse is never released (stepRail only releases nodes it revisits) —
    // a stale lock that stops every car routed through it, seizing the depot.
    this.locks.releaseAll(e.id);
    const prev = e.dest;
    e.dest = dest;
    const wasParked = e.tracker === null && !e.reverse;
    // CAUGHT MID PULL-IN. A car re-destined while nosing into a staging stall has
    // the back of the stall row ahead of it and a parked neighbour either side.
    // The moving re-rail below would prepend a 9u FORWARD stub — deeper into the
    // row — and route on from there: a hairpin, then a diagonal across the row
    // through the neighbour. Replayed on live0922rec that car wedged against the
    // parked car beside it until the watchdog, 18 stuck samples. It backs out
    // instead, exactly as it would had it finished parking first.
    const caught = !wasParked && e.tracker && !e.reverse ? this.midPullIn(e, prev) : false;
    if (caught) {
      const back = this.backOutFrom(e, dest, caught);
      if (back) {
        e.reverse = back;
        e.tracker = null;
        return;
      }
    }
    if (wasParked) {
      // PARKED IN A STAGING STALL: back out into the serving aisle the way a
      // driver does, swinging toward the way the route leaves (backOutFrom).
      const back = this.backOutFrom(e, dest);
      if (back) {
        e.reverse = back;
        e.tracker = null;
        return;
      }
    }
    // a car already rolling joins the lane it is on, going the way it points
    let rail = this.rebuildRail(e, undefined, !wasParked);
    if (!rail) return;
    // angle between the car's heading and the new route's first ~8u
    const probe = pointAt(rail.pts, rail.cum, Math.min(8, rail.total));
    const ang = wrapAngle(Math.atan2(probe.y - e.car.y, probe.x - e.car.x) - e.car.heading);
    if (wasParked) {
      // Any other PARKED nose-in car (charger and staging stalls backed out above;
      // bays pull through): back out on a fixed arc before pulling away.
      if (Math.abs(ang) > 1.75) {
        e.reverse = { remaining: 11, steer: -Math.sign(ang || 1) * 0.35 };
        e.tracker = null;
        return;
      }
    } else if (Math.abs(ang) > 1.75) {
      // MOVING re-rail (a mid-taxi reassignment): the new route's first segment
      // points >100° behind the car — following it verbatim drives the car
      // BACKWARD toward a graph node behind it (the reverse-course-mid-taxi bug).
      // Rebuild from a point one car-length AHEAD and PREPEND the car's real pose,
      // so the rail's first segment goes FORWARD. Position starts exactly at the car
      // (no teleport) and the car never reverses.
      //
      // …and the route on from that point leaves it the way the car is pointing
      // (routeFacing). From the NEAREST node it could start back toward the car,
      // which put a hairpin at the end of the stub: forward 9u, then turned about
      // inside a unit.
      const fwd = { x: e.car.x + Math.cos(e.car.heading) * 9, y: e.car.y + Math.sin(e.car.heading) * 9 };
      const forward = this.rebuildRail(e, [{ x: e.car.x, y: e.car.y }, fwd], false, false, e.car.heading);
      if (forward) rail = forward;
    }
    // seed the new rail's speed from the car's current speed so a MOVING car
    // re-railed mid-taxi (a lane change) eases on instead of braking to 0 and
    // re-accelerating (a visible stop-start). stepRail clamps it next tick.
    rail.v = Math.max(0, e.car.speed);
    e.tracker = rail;
  }

  /** Launch a departure: release the stall and route to the egress. */
  private startDeparture(id: string, e: Entry) {
    this.ledger.release(id);
    this.locks.releaseAll(id);
    e.stallId = null;
    // clear any commit-and-hold service state — a departer is no longer docked
    // to / driving toward a service stall (else it keeps a stale service lane +
    // playback and the dwell guard misfires on it).
    e.playback = "released";
    e.dwellStartMs = null;
    this.assignRail(e, { kind: "egress" });
  }

  /** Route a drivable path from `pose` to a stall along the one-way lanes. Charging
   *  stalls are reached via their northbound gap lane, turning in head-first at the
   *  stall's own row. */
  private routeToStall(pose: { x: number; y: number }, lane: Lane, stall: { x: number; y: number }, facing: number, heading?: number): Pt[] {
    // leaving a bay? pull FORWARD out the rear first, then route from the apron.
    // (A car leaving a charger has already backed out onto its gap lane facing north.)
    const be = this.bayExit(pose);
    const lead = be?.lead ?? [];
    const start = be?.start ?? pose;
    const hd = be ? be.heading : heading;
    if (lane === "dcfc" || lane === "l2") {
      const gx = gapLaneX(stall.x);
      const toGap = gapEntry(this.routeFrom(start, hd, { x: gx, y: SOUTH_LANE_Y - 2 }), gx);
      // Charger stalls are ANGLED 60° to the lane, leaning north: ride the lane to where
      // the stall's own axis crosses it (chargerTurnIn) and turn in along that axis, nose
      // first. The corner there is 60°, which the rail rounds at the car's own 11u
      // radius, and the last leg already points the way the car parks, so the dock
      // blend has nothing to do (arrivesAligned). (Until 2026-09-28 DCFC used an S-curve
      // to a north-facing pull-alongside stall, and both types were briefly square to
      // the lane.)
      return [...lead, ...toGap, chargerTurnIn(stall, facing, gx), { x: stall.x, y: stall.y }];
    }
    // PULL-THROUGH BAYS are entered through their SOUTH door only: ride the north
    // collector to the bay's own drive line, then straight north through the
    // forecourt and the door (sitePlan.fromCollector's rule). The generic branch
    // below aimed at a point 9u south of the stall and let the graph pick the
    // NEAREST node to it — for wash bay 3 that is the N1 lane's west stub, EAST of
    // the wash hall, so the last leg ran diagonally THROUGH the hall's east wall
    // (structureClearance.replay.test.ts, fresh0922: 1 car, 28 samples).
    if (lane === "wash" || lane === "service") {
      // …and it leaves the collector ABREAST of that drive line (LaneGraph.routeOff),
      // as a staging car leaves its aisle abreast of its stall. Routed to the graph
      // node nearest the drive line instead, a car for service bay 2 (x 138) coming
      // west along the collector drove on to Ng1 (x 126.5), turned about inside a
      // unit and came back (motionAudit, chase1006: a hairpin at every bay whose
      // nearest node is past it). The forecourt point is on the drive line, facing
      // north, so the last legs stay one straight run through the door.
      //
      // THE TURN OFF THE COLLECTOR MUST CLEAR CANOPY C'S SPINE COLUMN. A car turning
      // left off the eastbound lane into wash bay 3 (x 204) turns 7u past that column
      // (x 196.4..197.6, 3.2u south of the lane), and a body drawn round a corner swings
      // its tail out: replayed on the founder's run (twinRun.chase1006.json) one put its
      // tail into the column twice in two hours. No radius the leg allows clears it
      // (as drawn: R 2.9 -0.30u, R 5.8 -0.63u, R 8 -0.34u; only R 11 does, +0.36u,
      // and its tangent needs 24u of straight lane). Leaving the lane 3u PAST the
      // bay's line and taking the forecourt on a slight diagonal does: +0.33u, inside
      // an 11u door. So the forecourt point is moved along the collector, nearest
      // first, until the turn drawn as stepRail draws it (RailFlow.drawnClearance)
      // keeps BAY_TURN_CLEAR from every structure. Every other bay and direction keeps
      // its straight run (1.2-3.2u clear at the first candidate).
      let best: { pts: Pt[]; gap: number } | null = null;
      for (const shift of BAY_TURN_SHIFTS) {
        const fore = { x: stall.x + shift, y: FORECOURT_Y };
        const toCollector = this.graph.routeOff(start, hd, fore, NORTH);
        if (!toCollector) continue;
        const pts = [...lead, ...toCollector, { x: stall.x, y: stall.y }];
        const gap = drawnClearance(pts, layoutBoxes().structures);
        if (!best || gap > best.gap) best = { pts, gap };
        if (gap >= BAY_TURN_CLEAR) break;
      }
      if (best) return best.pts;
      return [...lead, ...this.routeFrom(start, hd, { x: stall.x, y: NORTH_LANE_Y }), { x: stall.x, y: stall.y }];
    }
    // parking / bays: approach a point one car-length BEHIND the parked heading,
    // then pull straight in — each car fans to its own stall and noses in facing
    // `facing`, instead of trailing others into a shared approach spot.
    // `facing` comes from parkedHeading, which points the car AWAY from its serving
    // aisle, so "behind the nose" is on the AISLE SIDE. (Not necessarily inside the painted
    // lane body — 67 of 113 are; see the block comment above for the measured split.)
    const ax = stall.x - Math.cos(facing) * APPROACH_BACK_U;
    const ay = stall.y - Math.sin(facing) * APPROACH_BACK_U;
    // Leave the road ABREAST of the stall and turn straight in (LaneGraph.routeOff).
    // Routing to the graph node nearest the approach point sent a car past its stall
    // as often as not — to a node beyond it — and back again: the founder's "it goes
    // past and then has to backtrack" (2026-10-01).
    const toStall = this.graph.routeOff(start, hd, { x: ax, y: ay }, facing)
      ?? this.routeFrom(start, hd, { x: ax, y: ay });
    return [...lead, ...toStall, { x: stall.x, y: stall.y }];
  }

  /** Reconcile render state + routes against a fresh backend snapshot. */
  reconcile(snap: TwinSnapshot) {
    this.hallDoors = readHallDoorMode(snap);
    // THE ARM SEAM. Adopt the backend's arm timings before anything reads them.
    // `public.ottoq_arm_timings` in otto-q-core is the one home for the robot's
    // motion budget; armStateMachine.ts used to define a second copy of it, which
    // is how the renderer and the orchestrator came to disagree about how long a
    // car stays mated. Applied FIRST and ahead of the layout guard, because the
    // demate window is read further down this same method (twinTetherLeftS) and a
    // held snapshot is replayed through here anyway. Idempotent and total.
    applyArmTimings(snap.arm?.timings);

    if (!this.layoutSettled) {
      this.pendingSnap = snap; // hold until the exact-stall map settles
      return;
    }
    // run switch: this snapshot belongs to a DIFFERENT sim run than the scene —
    // the old fleet's ids will never match again, so reset instead of letting
    // every old car flood the egress simultaneously (instant gridlock).
    const rid = snap.run?.sim_run_id ?? null;
    if (rid && this.runId && rid !== this.runId) this.resetScene();
    if (rid) this.runId = rid;

    // run STOP: same sim_run_id, but the run has gone terminal. The backend
    // empties the depot (ottoq_sim_stop_and_reset unplaces every vehicle and
    // clears every stall), so holding the last positions here is stale fiction.
    // Reset once on the live -> terminal edge, not on every poll thereafter.
    // `paused` counts as LIVE, so Pause holds the scene instead of clearing it.
    const status = snap.run?.status ?? null;
    // Hoisted: the clock re-anchor below must not run for a TERMINAL run. A run with no
    // status at all is treated as live, which is the pre-existing behaviour for feeds
    // that omit it — absence must not silently stop the world.
    let runIsLive = true;
    if (status) {
      const live = LIVE_RUN_STATUSES.has(status.toLowerCase());
      if (this.lastRunLive === true && !live) this.resetScene();
      this.lastRunLive = live;
      runIsLive = live;
    }

    // ─── T4: re-anchor the sim clock and refresh the leg contract ─────────────
    // Between snapshots simNow() runs off the WALL clock, so motion continues
    // (and stays correctly paced) if the feed stalls. This is the correction.
    const clockMs = Date.parse(snap.run?.sim_clock ?? "");
    // `runIsLive` gate: resetScene() just handed the clock back, and re-anchoring from a
    // TERMINATED run's sim_clock took it straight back again — the depot kept getting
    // later over a wiped scene and the scrub slider stayed disabled.
    if (runIsLive && Number.isFinite(clockMs)) {
      this.simAnchorClock = clockMs;
      this.simAnchorAt = performance.now();
      this.simSpeedX = Math.max(0.1, Number(snap.run?.speed_x ?? 1) || 1);
      this.tzOffsetMs = depotOffsetMs(clockMs);
    }
    // TRAVEL legs steer motion; DWELL legs describe what happens once parked —
    // and carry the only service windows on the wire, which is the arm's clock.
    // Newest wins per vehicle, so a re-planned move supersedes the one it replaced.
    this.legs.clear();
    this.dwells.clear();
    for (const l of snap.legs ?? []) {
      if (!l?.vehicle_id) continue;
      if (l.kind === "travel") {
        const prev = this.legs.get(l.vehicle_id);
        if (!prev || (l.seq ?? 0) >= (prev.seq ?? 0)) this.legs.set(l.vehicle_id, l);
        continue;
      }
      const w = this.parseDwell(l);
      if (!w) continue; // no usable window — publish nothing rather than invent one
      const list = this.dwells.get(l.vehicle_id);
      if (list) list.push(w);
      else this.dwells.set(l.vehicle_id, [w]);
    }
    const depot = useDepotStore.getState();
    const stalls = depot.stalls;
    const byLane: Record<string, typeof stalls> = { dcfc: [], l2: [], wash: [], service: [], staging: [] };
    const stallType = new Map<string, string>();
    const stallPos = new Map<string, { x: number; y: number }>();
    for (const s of stalls) {
      (byLane[s.type] ??= []).push(s);
      stallType.set(s.id, s.type);
      stallPos.set(s.id, { x: s.position.x, y: s.position.y });
    }
    // the depart gate reads stall TYPE every motion tick — keep it off the store
    this.stallTypes = stallType;
    // …and physicallyParked() reads the stall CENTRE just as often
    this.stallPos = stallPos;
    // OTTO-Q spatial policy: charging fills NORTH-first (nearest the wash/service
    // bays), so cars pool toward the top and only spill south as it fills.
    byLane.dcfc?.sort((a, b) => a.position.y - b.position.y);
    byLane.l2?.sort((a, b) => a.position.y - b.position.y);
    // Staging fills nearest the INGRESS first, so an arriving car parks close to
    // the entrance (short taxi, fans across the south rows) instead of trekking to
    // a far corner and bunching in a shared approach.
    const dIn = (s: (typeof stalls)[number]) => Math.hypot(s.position.x - INGRESS.x, s.position.y - INGRESS.y);
    byLane.staging?.sort((a, b) => dIn(a) - dIn(b));
    // PARKING DOCTRINE (MOTION-3): a car may PARK only for overnight staging, a
    // temporary hold, or an interrupted workflow. The renderer expresses that by
    // WHERE each NEW staging claim lands: DAYTIME holds fill the NE temp/overflow
    // block first (TW/TE columns + N1 row — reads as short-term congestion
    // staging, not overnight parking); deploy-ready cars pool toward the EGRESS
    // (west) so departures stage by the exit; OVERNIGHT (22:00–04:59 depot time)
    // everything may fill the perimeter carports — the real overnight park.
    // STABILITY BIAS is untouched: existing stall claims are never reshuffled;
    // ordering applies to NEW claims / lane changes only.
    //
    // STAGING IS NOT ONE UNDIFFERENTIATED LIST. The renderer draws 113 staging
    // stalls in two physically different places, and the ordering below is the
    // only thing that decides which a car gets:
    //   • CARPORT — the W/E/S perimeter runs under carports, 82 of the 113.
    //     This is the OVERNIGHT park. Daytime parking here is a failure state.
    //   • INTAKE  — the open NE block (N1 row + the TW/TE columns off the
    //     central aisle), 31 stalls. Short-hold pit-stop staging: temp holds,
    //     congestion waits, a car whose bay is not free yet.
    // Three orderings are built from those two zones, one per PURPOSE. Each is a
    // full PERMUTATION of the staging list, never a subset: a stall OTTO-Q named
    // by name must stay claimable, and the carports are a real overflow this
    // depot runs into whenever the 31-stall intake block fills — which, at the
    // 94-car staging peak the busy_day replay reaches, is most of the day.
    const hourFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: "America/Chicago" });
    const simHour = snap.run?.sim_clock ? Number(hourFmt.format(new Date(snap.run.sim_clock))) % 24 : 12;
    const overnight = simHour >= 22 || simHour < 5;
    const dOut = (s: (typeof stalls)[number]) => Math.hypot(s.position.x - EGRESS.x, s.position.y - EGRESS.y);
    /** INTAKE / temp hold — congestion holds and cars waiting for a bay. A car
     *  parked on the perimeter in daylight because it could not get what it
     *  needed is the failure state; it belongs in TEMP staging. Open NE block
     *  first, nearest the INGRESS within a zone; overnight the preference flips,
     *  because the perimeter carports ARE the overnight park. */
    /** The southernmost stall of each temp column sits IN the throat of the
     *  block's single aisle. Filling the throat first constricts entry to the
     *  whole block: measured on the busy_day replay, promoting just those two
     *  stalls ahead of the rest moved body-overlap 4090 -> 4538 samples (+11%)
     *  and wedged-car time 1977 -> 2137. Fill them last. */
    const atAisleMouth = (s: (typeof stalls)[number]) =>
      s.position.x > 222 && s.position.x < 272 && s.position.y > 165;
    const stagingIntake = [...(byLane.staging ?? [])].sort((a, b) => {
      const ca = Number(isCarportStall(a.position.x, a.position.y));
      const cb = Number(isCarportStall(b.position.x, b.position.y));
      if (ca !== cb) return overnight ? cb - ca : ca - cb;
      const ma = Number(atAisleMouth(a)), mb = Number(atAisleMouth(b));
      if (ma !== mb) return ma - mb;
      return dIn(a) - dIn(b);
    });
    /** ARRIVAL FALLBACK — an arrival OTTO-Q reserved nothing for. Ingress-first:
     *  the shortest taxi from the gate. Deliberately NOT the intake pool — the
     *  measurement is in the pool selector below. */
    const stagingIngressFirst = [...(byLane.staging ?? [])].sort((a, b) => dIn(a) - dIn(b));
    /** DEPLOY-READY — a car about to leave stages by the EXIT, and the
     *  nearest-to-egress stalls happen to be the west/south carports. That is a
     *  different thing from a car stranded on the perimeter and it is left
     *  alone: deliberately NO carport penalty here, so deploy-ready cars stop
     *  consuming the 33-stall intake block. Measured on the busy_day replay:
     *  penalising this pool too did not move deploy-ready cars off the perimeter
     *  — there is nowhere else for ~90 of them to be — it only pushed them into
     *  the intake block, and arrivals still landed 9/13 on the perimeter. */
    const stagingDeparture = [...(byLane.staging ?? [])].sort((a, b) => dOut(a) - dOut(b));

    const present = new Set<string>();
    const desiredStatus = new Map<string, StallStatus>();
    // TWIN STALL TRUTH (gaps G2/G7): stalls_status is the twin's authoritative
    // stall feed — the ONLY source for conditions no on-map vehicle explains
    // (faulted/offline chargers, reservations for inbound cars). Faulted stalls
    // recolor, WIN over vehicle-derived colors, and leave the assignment pool
    // so no car is ever routed onto a dead charger.
    //
    // A FAULT IS READ FROM EITHER FIELD (otto-q-core 0612): `status` 'faulted', or
    // `charger_state` 'Faulted' on a stall that reads otherwise. `twinDown` keeps
    // WHY (fault code, repair end) for the plan, the 3D field and the chip.
    const twinFaulted = new Set<string>();
    const twinDown = new Map<string, ChargerDown>();
    // ROBOTIC TETHER: the charge session has ended but the arm has not finished
    // demating, so OTTO-Q is refusing to move this car. Rebuilt from scratch every
    // snapshot — a tether is a ~11.5 s window, so a stale entry would show a cable on
    // a car that has already driven off. Absence means NOT tethered, never unknown.
    const tethered = new Set<string>();
    const tetherLeft = new Map<string, number>();
    const tetherDir = new Map<string, string>();
    const tetherPhase = new Map<string, string>();
    // Rebuilt wholesale, like the tether maps: a reservation is a short-lived
    // instruction and a stale one would steer a car to a stall it no longer has.
    const reservedFor = new Map<string, string>();
    const snapClockMs = Date.parse(String(snap.run?.sim_clock ?? ""));
    // A STUCK HALL DOOR (otto-q-core 0859) is a third reason a stall is out of use: the engine seats no car there, so
    // it leaves the pool like a fault. Unlike a fault it keeps the car inside, which the twin still places on the
    // stall (claimDown below honours that) and whose charge goes on (twinChargerFaulted holds only kind 'fault').
    const doorDowns = stuckDoorDowns(snap);
    for (const ss of snap.stalls_status ?? []) {
      const rsid = this.twinStall.get(ss.id);
      if (!rsid) continue;
      const st = String(ss.status ?? "").toLowerCase();
      const down = stallDownInFrame(ss, doorDowns);
      if (down) {
        twinFaulted.add(rsid);
        twinDown.set(rsid, down);
      } else if (st === "reserved") desiredStatus.set(rsid, "reserved");
      // The backend filters this to LIVE holds against the sim clock, so an
      // expired one never reaches here. First writer wins if a vehicle somehow
      // holds two — taking the later one would flip the car mid-approach.
      // A hold on a stall the twin has out of use is not followed: the engine
      // books no faulted charger, and a stale hold must not draw a car onto one.
      if (!down && typeof ss.reserved_by === "string" && !reservedFor.has(ss.reserved_by)) {
        reservedFor.set(ss.reserved_by, rsid);
      }
      if (ss.tethered === true) {
        tethered.add(rsid);
        if (typeof ss.tether_direction === "string") tetherDir.set(rsid, ss.tether_direction);
        if (typeof ss.tether_phase === "string") tetherPhase.set(rsid, ss.tether_phase);
        const untilMs = Date.parse(String(ss.tether_until ?? ""));
        // Both timestamps come from the SAME backend sim clock, so this subtraction
        // stays inside one domain. An unparseable or missing deadline falls back to a
        // full demate rather than zero: showing the cable a moment too long is a far
        // smaller lie than releasing a car the orchestrator still has locked.
        tetherLeft.set(
          rsid,
          Number.isFinite(untilMs) && Number.isFinite(snapClockMs)
            ? Math.max(0, (untilMs - snapClockMs) / 1000)
            : DISCONNECT_SECONDS,
        );
      }
    }
    // a stuck door on a stall the frame's rows do not list (an empty stuck post reads 'maintenance')
    for (const [tid, down] of doorDowns) {
      const rsid = this.twinStall.get(tid);
      if (rsid && !twinDown.has(rsid)) { twinFaulted.add(rsid); twinDown.set(rsid, down); }
    }
    this.twinTethered = tethered;
    this.twinChargerFaulted = new Set([...twinDown].filter(([, d]) => d.kind === "fault").map(([sid]) => sid));
    this.twinDoorStuck = new Set([...twinDown].filter(([, d]) => d.kind === "door").map(([sid]) => sid));
    this.twinTetherLeftS = tetherLeft;
    this.twinTetherDirection = tetherDir;
    this.twinTetherPhase = tetherPhase;
    this.twinReservedFor = reservedFor;
    // THE CABIN CLEANS (otto-q-core 0758): the interior tidy a car's fast-charger arm is
    // doing, with its times, off each visit atom. Rebuilt wholesale like the tether
    // maps: a step the twin has closed must stop the arm on the next frame. The times
    // stay on the backend's sim clock (epoch ms), the one domain simNow() runs in.
    const cabin = new Map<string, CabinClean>();
    const models = new Map<string, FleetModelKey>();
    publishVehiclePorts(snap.fleet?.vehicles ?? []);
    publishVehicleModels(snap.fleet?.vehicles ?? []);
    for (const bv of snap.fleet?.vehicles ?? []) {
      const c = cabinCleanOf(bv, (id) => this.twinStall.get(id));
      if (c) cabin.set(bv.id, c);
      const model = fleetModelKeyFor(bv);
      if (model) models.set(bv.id, model);
    }
    this.cabinCleans = cabin;
    this.vehicleModels = models;
    // THE BAY SEATS (otto-q-core 0762): when the twin seated each car in a bay and when its
    // timer ends the work, on the backend's sim clock. Rebuilt wholesale like the cleans.
    const seats = new Map<string, { sinceMs: number | null; endsMs: number | null; stall: string | null; work: string[] | null; brakes: boolean }>();
    for (const bv of snap.fleet?.vehicles ?? []) {
      const seat = bv.bay_seat;
      if (!seat || typeof seat !== "object") continue;
      const at = (v: unknown) => { if (typeof v !== "string") return null; const t = Date.parse(v); return Number.isFinite(t) ? t : null; };
      seats.set(bv.id, {
        sinceMs: at(seat.since), endsMs: at(seat.ends_at),
        stall: typeof bv.stall_id === "string" ? this.twinStall.get(bv.stall_id) ?? null : null,
        // what the seat is for (otto-q-core 0843), so a service bay's tire machine plays only for a tire job
        work: Array.isArray(seat.work) ? seat.work.filter((w): w is string => typeof w === "string") : null,
        // the seat renews the brakes (0870, as vehicleQCard reads it): the tire machine parks its arms for the technician
        brakes: seat.brakes === true && Array.isArray(seat.work) && seat.work.includes("mechanical_pm"),
      });
    }
    this.baySeats = seats;
    // THE WHEEL WALLS (otto-q-core 0864): the sets OTTO-Q holds in each service bay's walls and the cell each stands
    // in, re-keyed to the renderer's bay ids. Rebuilt wholesale: a set the twin no longer names is gone the next frame.
    const walls = readWheelWalls(snap.wheel_walls);
    if (walls) {
      const byBay = new Map<string, WheelWallStock>();
      for (const [twinId, w] of walls) { const rid = this.twinStall.get(twinId); if (rid) byBay.set(rid, w); }
      this.wheelWalls = byBay;
    } else this.wheelWalls = null;
    // several vehicles can appear in ONE snapshot (twin ticks cover 30 sim-min):
    // stagger their spawn points back along the entrance road so they never
    // materialize stacked on top of each other at the gate.
    let spawnIdx = 0;
    // GATE BACKPRESSURE: cap how many drive-ins may be in the entry pipeline at
    // once (still routed + still in the south gate band). Beyond the cap, new
    // arrivals defer to the next poll instead of flooding the entrance road.
    let enteringActive = 0;
    // cars currently backing out of / driving to a SERVICE stall — a batch
    // charger reassignment must NOT release them all at once (mutual-reverse
    // gridlock in the staging rows), so approaches are metered like the gate.
    let serviceApproaching = 0;
    for (const [, te] of this.entries) {
      if (te.tracker && te.car.y > 195 && te.vstatus !== "departing") enteringActive++;
      if (isServiceLane(te.lane) && te.playback === "enroute" && te.vstatus !== "departing") serviceApproaching++;
    }
    // The twin's own seating, this frame (ownStall only): renderer stall -> the car the twin has in it, or holds it for.
    const seated = new Map<string, string>();
    if (this.ownStall) {
      const onSnapshot = new Set<string>();
      for (const [vid, sid] of reservedFor) seated.set(sid, vid);
      for (const bv of snap.fleet?.vehicles ?? []) {
        onSnapshot.add(bv.id);
        const sid = bv.stall_id ? this.twinStall.get(bv.stall_id) : undefined;
        if (sid) seated.set(sid, bv.id);
      }
      for (const id of [...this.stallWaits.keys()]) if (!onSnapshot.has(id)) this.stallWaits.delete(id);
    }

    for (const bv of snap.fleet?.vehicles ?? []) {
      // Incident: a tow-requested vehicle CANNOT drive. If it's on-map, freeze it
      // exactly where it is (keeping its stall claim) until the twin retrieves it
      // (emergency_staged) or removes it; if it was never rendered (road incident
      // while deployed), it stays off-map until retrieval.
      if (bv.state === "tow_requested") {
        const te = this.entries.get(bv.id);
        if (te) {
          present.add(bv.id);
          te.tracker = null;
          te.car.speed = 0;
          te.vstatus = "maintenance";
          if (te.stallId) desiredStatus.set(te.stallId, "offline");
          this.entries.set(bv.id, te);
        }
        continue;
      }
      let m = mapState(bv.state, bv.stall_id);
      if (!m) continue;
      // A CABIN STOP (otto-q-core 0817). The car was sent to a fast-charger post for its interior deep clean and stands
      // there, not plugged in. Its state word is "charged, holding", which mapState reads as staging. The engine's own
      // mark on the atom says the car belongs on the post, so it is drawn there: on the fast-charger lane, not
      // charging (no charge arm mates), with the cleaning arm at work once the program starts. Absent the mark, which
      // is every fixture and every older backend, nothing here changes.
      let cabinStopPost: string | null = null;
      if (m.lane === "staging" && bv.state === "charge_complete_holding") {
        const post = cabinStopOf(bv, (id) => this.twinStall.get(id));
        if (post && stallType.get(post) === "dcfc") {
          m = { lane: "dcfc", vstatus: "staging", sstatus: "occupied" };
          cabinStopPost = post;
        }
      }
      present.add(bv.id);
      let e = this.entries.get(bv.id);
      const oem = bv.platform ?? e?.oem ?? "waymo";
      const soc = bv.soc ?? e?.soc ?? 0;

      // ── A STALL THAT WENT DOWN UNDER A CAR'S CLAIM ────────────────────────────
      // Chase, 2026-10-07: "If it falls mid run, make sure OTTO-Q is aware of that
      // and route cars away from that specific charger." The engine does: it books
      // no faulted charger and moves the car it interrupted. The renderer must agree,
      // and three branches below used to keep a car on the stall it already held —
      // the commit-and-hold (a car still DRIVING to a charger that faulted kept
      // driving there), the stability bias (same lane, keep the stall) and the
      // overflow wait. So: a car whose stall is down is re-placed from the pool, which
      // never holds a down stall, UNLESS the twin itself still says the car stands on
      // that stall — the interrupted session's car before the twin has moved it. That
      // car stays until the twin moves it; the renderer only draws.
      // Inert when no stall is down, which is every captured fixture (none carries
      // stalls_status), so no replay or ratchet can move because of it.
      const twinPlacesHere = !!e?.stallId && !!bv.stall_id && this.twinStall.get(bv.stall_id) === e.stallId;
      const claimDown = !!e?.stallId && twinFaulted.has(e.stallId) && !twinPlacesHere && e.stallId !== cabinStopPost;

      // COMMIT-AND-HOLD: a car driving to / dwelling at a SERVICE stall must be
      // SEEN docked (the charge/wash) before a downstream twin flip re-lanes it.
      // While committed and inside the dwell floor, suppress the lane change:
      // keep the car on its service rail, keep its service paint/dot, just
      // refresh identity + SoC. Once the floor elapses we flip to "released" and
      // the normal reconcile below resyncs to the CURRENT twin state (a bounded
      // catch-up — never a leg replay), taking the car to staging or its next
      // service leg per live truth.
      //
      // …WITH ONE EXCEPTION, AND IT IS THE SECOND HALF OF THE ARM DEFECT.
      // The hold exists to protect a drive-in and a first visible dock against a
      // twin flip that has no stall of its own to point at — "this car is now
      // staged / deployed", which is a PREDICTION about where it will be. It was
      // also suppressing the case where the twin has ALREADY PUT THE CAR SOMEWHERE
      // ELSE: a new SERVICE stall, named explicitly, resolvable in this layout.
      // That is not a prediction, it is a position, and holding it draws the car
      // on a stall the twin says it has left — the founder's "car drawn on L2-27
      // while the twin says DCFC-07", for up to a full DWELL_FLOOR_MS. Worse, the
      // stall it is squatting on has already been freed for someone else, so the
      // ledger hands the next car a claim it cannot honour.
      //
      // A service→service move IS the next real step of the visit (charge → wash).
      // Draw the car where the twin says it is; the floor still applies to every
      // other flip, which is the case the hold was built for.
      //
      // Nor is a car held to a stall that has gone DOWN (claimDown, above): being
      // seen docking at a faulted charger is the one dock the hold must not protect.
      if (e && isServiceLane(e.lane) && e.playback !== "released" && !claimDown) {
        const newLane: Lane | "gate" | null = m.lane === "gate" ? "staging" : m.lane;
        const stillSameDock = newLane === e.lane;
        const twinStallNow = bv.stall_id ? this.twinStall.get(bv.stall_id) : undefined;
        const twinMovedToAnotherService =
          isServiceLane(newLane) && !!twinStallNow && twinStallNow !== e.stallId;
        if (!stillSameDock && !twinMovedToAnotherService && !this.floorMet(e)) {
          e.soc = soc;
          e.oem = oem;
          if (bv.av_id) e.avId = bv.av_id;
          if (bv.make) e.make = bv.make;
          if (e.stallId) {
            desiredStatus.set(e.stallId, e.lane === "dcfc" || e.lane === "l2" ? "charging" : "servicing");
          }
          this.entries.set(bv.id, e);
          continue;
        }
        if (this.floorMet(e)) e.playback = "released";
      }

      // NO QUEUE LINES: a vehicle is ALWAYS in a stall (charging/wash/service/
      // staging) or TAXIING between them. An arriving car ("gate") drives in from
      // the ingress; "entering" therefore means "spawn at the gate and drive".
      const entering = m.lane === "gate";
      // WHAT THE ARRIVAL ACTUALLY NEEDS — not an invented park.
      //
      // 'arrived_at_gate' is a vehicle_state WORD. It says nothing about the work
      // the car came in for, so mapState (which can only see the word) reports
      // gate/staging. OTTO-Q's real answer is the STALL it reserved, and the lane
      // was hardcoded to "staging" here, throwing that away: a car with a
      // charger held for it was given a parking space instead. The depot is a
      // PIT STOP — ~90% of returns are a quick DCFC turnaround — so this sent a
      // stream of arrivals to park rather than to the work they came in for.
      //
      // The stall's TYPE is the lane. Only when OTTO-Q reserved nothing does the
      // car fall back to staging, and then to INTAKE staging, never the perimeter.
      //
      // WHERE THE RESERVATION ACTUALLY COMES FROM. OTTO-Q's assignment reaches this
      // file on the COMMAND BUS — acceptStallCommand, fed by ottoq/executors on
      // 'assign_stall' — and is held in `commanded`. It is NOT in the snapshot:
      // ottoq_twin_snapshot publishes `stall_id` as `v.current_stall_id`, which is
      // where the car IS, not what was held for it. This first read `bv.stall_id`
      // alone and called it "what OTTO-Q reserved". For a car at the gate that field
      // is normally null, so the reservation almost never resolved and the arrival
      // fell through to staging anyway — the exact defect this block exists to fix,
      // still present behind a comment claiming otherwise. Its tests passed because
      // they set the field the code read.
      //
      // The command wins. current_stall_id is kept only as a SECOND source and only
      // for what it honestly is: a car that already physically holds a stall should
      // be driven to that stall. Absent both, no reservation is invented.
      const commandedStall = this.commanded.get(bv.id)?.renderStallId;
      const reservedStall = commandedStall
        ?? (bv.stall_id ? this.twinStall.get(bv.stall_id) : undefined)
        // OTTO-Q'S PRE-ARRIVAL HOLD. A car still en route has no command and no
        // current_stall_id, so both sources above are empty and this used to
        // fall through to the driver picking a staging stall itself — from a
        // pool sorted by distance to the gate, whose nearest entries are the
        // south perimeter carports. Meanwhile OTTO-Q was holding a short-term
        // spot for that exact vehicle that nothing ever drove to. The car
        // parked on the ring on screen and the hold expired unused.
        //
        // The twin does not decide where cars go. Now that the snapshot names
        // who each reservation is for, honouring it is both the fix and the
        // doctrine.
        ?? this.twinReservedFor.get(bv.id);
      const reservedLane = reservedStall
        ? STALL_TYPE_LANE[stallType.get(reservedStall) ?? ""] ?? null
        : null;
      let lane: Lane;
      if (bv.state === "arrived_at_gate") {
        lane = reservedLane ?? "staging";
      } else if (m.lane === "gate") {
        // no other state maps to "gate" today; a TOTAL fallback, not a cast
        lane = "staging";
      } else {
        lane = m.lane;
      }
      // STABILITY BIAS: once a car holds a stall in this lane, it KEEPS it.
      // Migrating parked/en-route cars to a "better" stall caused fleet-wide
      // reshuffles (everyone backing out at once). Reassignment happens ONLY on
      // a lane change (a real new service step) — or when the stall it holds has
      // gone down (claimDown): a stall that is out of use is not a stall to keep.
      const namedStall = bv.stall_id ? this.twinStall.get(bv.stall_id) : undefined;
      // One exception (ownStall only): a parking stall this driver chose for itself is not a place the twin gave the car.
      const guessEnds = this.ownStall && !!e?.guessed && lane === "staging" && !!namedStall && namedStall !== e.stallId
        && !e.reverse && !this.ledger.isHeld(namedStall);
      if (e && e.lane === lane && e.stallId && !claimDown && !guessEnds) {
        desiredStatus.set(e.stallId, m.sstatus);
        e.vstatus = m.vstatus;
        e.oem = oem;
        e.soc = soc;
        if (bv.av_id) e.avId = bv.av_id;
        if (bv.make) e.make = bv.make;
        // MOTION-RESIDUE REPAIR: a car can be tracker-nulled AWAY from its stall
        // (departure-stagger wait, tow freeze) and then re-adopted by the backend
        // into the same lane. This branch used to keep it frozen mid-lane at a
        // mid-turn heading forever — the "diagonal car between stalls" defect.
        // If it has no route and isn't physically at its stall pose, re-route it.
        if (!e.tracker && !e.reverse) {
          const st = stalls.find((s) => s.id === e.stallId);
          if (st) {
            const off = Math.hypot(e.car.x - st.position.x, e.car.y - st.position.y);
            // POSITION residue only. The heading disjunct that used to sit here
            // (`|| dh > 0.2`) fired on cars that had just docked PERFECTLY.
            // A charger pull-in used to end with the nose still swinging: the
            // car arrived heading west along the column and settled to the
            // stall's north heading via the parked branch in tickMotion, which
            // eased it to within 1e-3 every tick. (That settle is gone — the
            // dock blend now takes the swing while the car is still moving and
            // the arrival sets the heading exactly.) Reconcile polls far faster
            // than that ease converged, so it caught freshly-docked cars mid-turn
            // (measured: off=0.00, dh=0.221) and re-railed them — and because
            // such a car is parked nose-in, assignRail answered with an 11u
            // REVERSE back-out plus a ~140u loop back to the stall it was
            // already sitting in. In a saturated charger column the parked
            // neighbours block that loop, so the car wedged ~2.4u OUTSIDE its
            // own stall permanently, with the 45s watchdog rebuilding a route
            // it could never drive. Heading self-heals; position does not.
            //
            // ── DEPART GATE (1 of 5): THE RESIDUE RE-RAIL ────────────────────
            // This is a door out of a DCFC stall like any other, and it was open.
            // The lane-change gate below cannot cover it — that one requires
            // `lane !== e.lane` and this branch only runs when they are EQUAL —
            // so a car docked on a charger with the arm mid-cycle, handed enough
            // position residue, was re-railed and drove off WITH THE CONNECTOR
            // IN ITS PORT.
            //
            // MEASURED, this tree, gate deleted, by the harness in
            // TwinMotionDriver.residuegate.test.ts: a car on DCFC-01 with its arm
            // at phase 'charging' and 3.0u of position residue was handed a
            // 330.38u rail and had travelled 25.02u of it four polls later;
            // after 24 polls, 185.02u of arc. Straight-line, measured from the
            // STALL (not from the displaced start pose, which sits 3.0u off it):
            // 22.74u and 104.88u. armHoldRefusals stayed 0 the whole way —
            // the gate reported nothing while the connector was being dragged.
            // Repairing a car's pose is not more urgent than not tearing an arm
            // off it: refuse, and the next poll retries. The refusal is bounded
            // by armGate's HOLD_CAP_S, so the residue is repaired late rather
            // than not at all.
            if (off > 1.8 && this.armReleases(e)) {
              this.assignRail(e, { kind: "stall", lane: lane as Lane, x: st.position.x, y: st.position.y, heading: e.stallHeading });
              e.departFor = 0;
            }
          }
        }
        this.entries.set(bv.id, e);
        continue;
      }
      // ── DEPART GATE (2 of 5): A LANE CHANGE OFF A CHARGER ────────────────
      // The twin has re-tasked this car — charge → wash, charge → staging, the
      // ordinary end of a pit stop — and it is sitting PARKED in a DCFC stall
      // with the OTTO-CHARGE ARM still on it. Hold the MOTION here, before any
      // stall is claimed, so the car keeps its charger and nothing is routed
      // onto the space its body is occupying.
      //
      // The twin's new status IS published, and that is not a leak in the gate,
      // it is the mechanism: the roster flip away from 'charging' is exactly what
      // tells both this driver's arm session and ChargingArm's that the charge
      // session is over and the demate may begin. Suppress it and the arm stays
      // latched forever, waiting on a release the hold is itself preventing.
      // The stall stays painted 'charging' because it truthfully still is —
      // there is a car on it with a connector in its port.
      //
      // The same door, in the same lane: a car parked on a DCFC stall that has
      // gone DOWN (claimDown) is re-placed below, which is a way out of the stall
      // like a lane change. The arm still has to let go of it first.
      if (e && (lane !== e.lane || claimDown) && e.lane === "dcfc" && e.stallId
          && !e.tracker && !e.reverse && !this.armReleases(e)) {
        e.vstatus = m.vstatus;
        e.oem = oem;
        e.soc = soc;
        if (bv.av_id) e.avId = bv.av_id;
        if (bv.make) e.make = bv.make;
        desiredStatus.set(e.stallId, "charging");
        this.entries.set(bv.id, e);
        continue; // retry next poll; the demate is bounded (armGate HOLD_CAP_S)
      }
      // WAIT FOR THE TWIN'S STALL (ownStall only). The twin moves a chain of cars in one tick: A leaves X, B takes X. Here A
      // still stands in X when B is read, or the twin holds A with no stall for a tick. The pools below then give the car the
      // first free stall, and the stability bias above keeps it there: after 45 minutes of a 600-car evening 11% of the
      // parked cars stood in a stall the twin had not given them, and each one kept the next car out of its own. So the car
      // stays where it is (at the gate: not drawn yet) until its stall is free. The wait is bounded: after two more ticks
      // the pools take over, as they do for the live twin.
      if (this.ownStall) {
        const holder = namedStall ? this.ledger.holderOf(namedStall) : undefined;
        const taken = !!namedStall && !twinFaulted.has(namedStall) && !!holder && holder !== bv.id;
        const placeGone = !!e?.stallId && (seated.get(e.stallId) ?? bv.id) !== bv.id;
        const waits = !this.commanded.has(bv.id) && !claimDown && (e ? !!e.stallId && lane !== e.lane : true)
          && (namedStall ? taken : !!e && lane === "staging" && !reservedStall && !placeGone);
        if (!waits) this.stallWaits.delete(bv.id);
        else {
          const w = this.stallWaits.get(bv.id) ?? { clock: snapClockMs, ticks: 0 };
          if (w.clock !== snapClockMs) { w.clock = snapClockMs; w.ticks++; }
          this.stallWaits.set(bv.id, w);
          if (w.ticks < 2) {
            if (e) {
              e.vstatus = e.lane === "staging" && isServiceLane(lane) ? "staging" : m.vstatus;
              e.oem = oem;
              e.soc = soc;
              if (bv.av_id) e.avId = bv.av_id;
              if (bv.make) e.make = bv.make;
              if (e.stallId) desiredStatus.set(e.stallId, "occupied");
              this.entries.set(bv.id, e);
            }
            continue;
          }
        }
      }
      // THREE POOLS, NOT ONE LIST. Previously this named only two states and let
      // EVERYTHING else fall through to the raw ingress-sorted list, whose
      // nearest-to-INGRESS entries are the SOUTH PERIMETER CARPORT rows. Every
      // unnamed staging state — arrivals, emergency-staged, out-of-service —
      // therefore got a perimeter park by default.
      //
      // The unreserved arrival deliberately keeps the ingress-first ordering, and
      // this is the honest part: routing it to the NE intake block MEASURES WORSE.
      // Replaying the captured busy_day run (116 vehicles, 94 simultaneous
      // staging claims against 33 non-carport staging stalls) with arrivals sent
      // to intake: wedged-car time 1977 -> 2383 samples (+21%), because the block
      // is reached up the EAST AVENUE — the 14.31u corridor between the TE and E
      // columns that the fixture's own ratchet comment names as an unclosed
      // clearance conflict — and it is already full of day holds. An arrival
      // queued in the depot's narrowest corridor is worse for it and for
      // everyone behind it than a short taxi to the carport row beside the gate.
      // The structural fix is depot capacity (33 short-hold stalls cannot serve a
      // 94-car staging peak), not a different sort order here.
      //
      // What DOES move the arrival off the perimeter is the lane fix above: an
      // arrival OTTO-Q reserved a charger or bay for now drives to it and never
      // asks this pool at all.
      const stagingPool = lane !== "staging" ? null
        : bv.state === "staged_for_departure" ? stagingDeparture
        : bv.state === "arrived_at_gate" ? stagingIngressFirst
        : stagingIntake;
      // A stall that is down is no candidate, with one exception: the post of this car's own cabin stop (otto-q-core
      // 0820). A cabin stop does not use the charger, so the engine may seat it on a post whose charger is faulted,
      // and the car is drawn where the engine put it.
      const cands = (stagingPool ?? byLane[lane] ?? []).map((s) => s.id)
        .filter((sid) => !twinFaulted.has(sid) || sid === cabinStopPost);
      // EXACT-STALL FIDELITY: if the twin named this vehicle's stall and it maps
      // to a renderer stall in the right zone, claim exactly that one — what you
      // see is literally OTTO-Q's assignment. Zone-based pick is the fallback
      // (unmapped stall, renderer/twin drift, or stale local claim).
      let stallId: string | null = null;
      // OTTO-Q FIRST. An accepted orchestration command outranks the twin's own
      // stall pick, so what you see on screen is literally the decision the
      // funnel emitted. `cands` is already filtered to the lane the twin's state
      // implies, so a commanded stall in the WRONG lane simply is not a
      // candidate — the car follows the twin and the mismatch is recorded
      // rather than fought.
      const order = this.commanded.get(bv.id);
      if (order) {
        if (cands.includes(order.renderStallId) && this.ledger.claim(bv.id, order.renderStallId)) {
          stallId = order.renderStallId;
          order.laneMismatch = null;
        } else if (!order.arrived) {
          order.laneMismatch =
            `commanded stall ${order.renderStallId} is not available in the ${lane} lane the twin put this vehicle in`;
        }
      }
      const exact = bv.stall_id ? this.twinStall.get(bv.stall_id) : undefined;
      if (!stallId && exact && cands.includes(exact) && this.ledger.claim(bv.id, exact)) stallId = exact;
      // ownStall only: a stall that the twin names for another car is the last one to take
      if (!stallId && this.ownStall) stallId = this.ledger.claimFirstFree(bv.id, cands.filter((sid) => (seated.get(sid) ?? bv.id) === bv.id));
      if (!stallId) stallId = this.ledger.claimFirstFree(bv.id, cands);
      if (!stallId) {
        // overflow (no free stall in the target lane): a NEW car stays off-map
        // until a stall frees. An EXISTING car that just LANE-CHANGED must not
        // keep squatting on its old stall (a twin-washing car parked on a charger
        // visually blocks it forever — the "not moving to its next assignment"
        // defect): pull it out to a staging spot to wait its turn instead.
        if (e) {
          // …and a car whose stall went DOWN with no other stall free in its lane
          // waits the same way, rather than keep driving to (or sit on) the down
          // stall.
          if ((e.lane !== lane || claimDown) && lane !== "staging") {
            // temporary congestion hold (doctrine case 2): wait in the NE temp
            // block, not the overnight carports
            const stageCands = stagingIntake.map((s) => s.id).filter((sid) => !twinFaulted.has(sid));
            const st2 = this.ledger.claimFirstFree(bv.id, stageCands);
            // GUARD (mirror of the stall-unchanged check below): claimFirstFree
            // returns the car's OWN staging stall on every later poll while the
            // target lane stays full — rebuilding the route each time made the
            // car perpetually back out, loop over the gate road and re-park
            // (diagonal bodies in the staging rows + entrance-road churn).
            // Only route when the claimed stall is genuinely NEW.
            if (st2 && st2 !== e.stallId) {
              const s2 = stalls.find((s) => s.id === st2)!;
              const sh2 = parkedHeading("staging", s2.position.angle, s2.position.x, s2.position.y);
              this.assignRail(e, { kind: "stall", lane: "staging", x: s2.position.x, y: s2.position.y, heading: sh2 });
              e.stallId = st2;
              e.stallHeading = sh2;
              e.lane = "staging";
              desiredStatus.set(st2, "occupied");
            } else if (st2) {
              // already waiting in this very stall — just keep it held
              e.lane = "staging";
              desiredStatus.set(st2, "occupied");
            }
          }
          // HONEST HOLD: while overflow-waiting in a staging spot, show 'staging'
          // — never draw a car as charging/washing while it sits in a carport.
          e.vstatus = e.lane === "staging" && isServiceLane(lane) ? "staging" : m.vstatus;
          e.oem = oem;
          e.soc = soc;
          this.entries.set(bv.id, e);
        }
        continue;
      }
      const stall = stalls.find((s) => s.id === stallId)!;
      const sp = { x: stall.position.x, y: stall.position.y };
      const sh = parkedHeading(lane, stall.position.angle, stall.position.x, stall.position.y);
      if (!e) {
        // first seen: entering cars — and, once primed, ANY newly-appearing car
        // (state hop between polls) — start at the ingress and DRIVE to their
        // stall; only the initial snapshot places the fleet parked in-place.
        const driveIn = entering || this.primed;
        let spawn: { x: number; y: number } | null = null;
        if (driveIn) {
          if (enteringActive >= MAX_ACTIVE_ENTERING) {
            // gate pipeline full — defer this arrival to the next snapshot
            this.ledger.release(bv.id);
            continue;
          }
          // ORDERLY GATE QUEUE: line arrivals up SINGLE-FILE receding EAST along
          // the approach road (arrivals enter east, depart west — so the queue
          // never mixes with the egress stream). The old placement alternated
          // ±9 east/west, which parked cars ABREAST across the entrance — a row
          // shoulder-to-shoulder at the gate reads as a pile-up; a line receding
          // back up the approach reads as a queue, which is what a real depot
          // does. Clamped to stay on-map.
          // ADMISSION CONTROL: only take a spot that's physically CLEAR. Every
          // poll reuses the same offsets, so spawning blind dropped new arrivals
          // ON TOP of still-taxiing ones — an overlapped plug at the ingress that
          // gridlocked the whole depot. No clear spot → defer to the next poll.
          for (let i = spawnIdx; i < 10 && !spawn; i++) {
            const p = { x: INGRESS.x + 6 + i * SPAWN_PITCH, y: INGRESS.y - 2 };
            if (p.x > QUEUE_MAX_X) break; // past the gate's catchment — defer instead
            let clear = true;
            for (const [, other] of this.entries) {
              if (Math.hypot(other.car.x - p.x, other.car.y - p.y) < SPAWN_CLEARANCE) { clear = false; break; }
            }
            if (clear) { spawn = p; spawnIdx = i + 1; }
          }
          if (!spawn) {
            // spawn row full/blocked this poll — defer this arrival to the next
            // snapshot rather than materializing off-map or on another car.
            this.ledger.release(bv.id);
            continue;
          }
          enteringActive++;
        }
        // off-gate spawns face ALONG the road toward the gate (a car facing
        // NORTH into the fence 5u away can't make the turn — min radius ~11u
        // swept it across the fence line); only the on-axis spot faces north.
        const spawnHeading = !spawn ? NORTH
          : spawn.x - INGRESS.x > 4 ? Math.PI
          : spawn.x - INGRESS.x < -4 ? 0
          : NORTH;
        const start = driveIn && spawn
          ? { x: spawn.x, y: spawn.y, heading: spawnHeading }
          : { x: sp.x, y: sp.y, heading: sh };
        e = this.createEntry(bv.id, start, lane, m.vstatus, oem, soc);
        e.avId = bv.av_id ?? "";
        e.make = bv.make ?? "";
        e.stallId = stallId;
        e.stallHeading = sh;
        if (driveIn) {
          this.assignRail(e, { kind: "stall", lane, x: sp.x, y: sp.y, heading: sh });
          if (spawn && spawn.x > GATE_QUEUE_TURN_X + 1) {
            const queued = this.rebuildRail(e, [{ x: spawn.x, y: spawn.y }, { x: GATE_QUEUE_TURN_X, y: spawn.y }]);
            if (queued) e.tracker = queued;
          }
          // A gate-queue arrival APPEARS here, so it can appear already pointing
          // down its own rail. Facing along the road (west) while the rail's first
          // leg angles toward the gate throat, it swung up to ~47° in its first
          // 0.3u — every arrival spun on the spot as it materialised (the gate
          // mouth was the second-busiest tight-turn hot spot in fresh0922).
          if (spawn && e.tracker && e.tracker.total > 1) {
            e.car.heading = pointAt(e.tracker.pts, e.tracker.cum, 0).heading;
          }
          if (isServiceLane(lane)) serviceApproaching++;
        }
      } else if (e.stallId !== stallId) {
        // SERVICE-APPROACH STAGGER: a parked car reassigned to a charger/bay
        // waits its turn — releasing a whole batch at once makes them all back
        // out simultaneously into a mutual-reverse gridlock in the staging rows.
        const parked = e.tracker === null && !e.reverse;
        if (isServiceLane(lane) && parked && serviceApproaching >= MAX_ACTIVE_SERVICE_APPROACH) {
          e.soc = soc;
          e.oem = oem;
          if (bv.av_id) e.avId = bv.av_id;
          if (bv.make) e.make = bv.make;
          // GIVE THE NEW CLAIM BACK. The claim above already moved this car's
          // ledger entry to the new stall, which RELEASED the stall it is still
          // parked in — so the next car to ask was handed a stall with a body on
          // it, and two entries carried the same stallId. Replaying the
          // 2026-09-22 live run: a car sent to STAGE-58 queued behind the car
          // still parked there, holding the Sg0 junction, and six cars stacked up
          // behind it on the south collector.
          if (e.stallId) this.ledger.claim(bv.id, e.stallId);
          else this.ledger.release(bv.id);
          if (e.stallId) desiredStatus.set(e.stallId, "occupied"); // holds its staging spot
          this.entries.set(bv.id, e);
          continue; // retry next poll when a slot frees
        }
        // re-assigned to a new stall → taxi there (backing out first if it was
        // parked and the route starts behind its nose)
        this.assignRail(e, { kind: "stall", lane, x: sp.x, y: sp.y, heading: sh });
        e.stallId = stallId;
        e.stallHeading = sh;
        if (isServiceLane(lane)) serviceApproaching++;
      }
      e.lane = lane;
      e.guessed = stallId !== namedStall;
      e.vstatus = m.vstatus;
      desiredStatus.set(stallId, m.sstatus);
      e.oem = oem;
      e.soc = soc;
      // COMMIT-AND-HOLD state (this path only runs on a NEW/RE-assignment; the
      // stability branch above already `continue`d): a car assigned to a SERVICE
      // stall is "enroute" while it drives there, or "docked" if it was placed
      // parked in-place at it (initial snapshot of a mid-charge car). Any
      // non-service assignment releases the hold.
      if (isServiceLane(lane)) {
        if (e.tracker || e.reverse) {
          e.playback = "enroute";
          e.dwellStartMs = null;
        } else {
          e.playback = "docked";
          e.dwellStartMs = performance.now();
        }
      } else {
        e.playback = "released";
        e.dwellStartMs = null;
      }
      this.entries.set(bv.id, e);
    }

    // departures: rendered but no longer held by the backend → drive to egress.
    // STAGGERED: a deploy wave can release 50+ vehicles in one snapshot; routing
    // them all simultaneously saturates the perimeter road and gridlocks the
    // depot. Only MAX_ACTIVE_DEPARTING drive at once — the rest wait parked
    // (keeping their stall so nobody is routed into an occupied spot) and are
    // released from the queue as active departers reach the egress.
    let activeDeparting = 0;
    for (const [, e] of this.entries) {
      if (e.vstatus === "departing" && e.tracker) activeDeparting++;
    }
    for (const [id, e] of this.entries) {
      if (present.has(id)) continue;
      // COMMIT-AND-HOLD: a car mid-service-dwell that vanishes from the snapshot
      // (twin already deployed it) must still be SEEN docked for the floor before
      // it departs — hold one more poll, keep its stall painted, don't launch.
      if (e.playback === "docked" && !this.floorMet(e) && !this.dwellCapped(e)) {
        if (e.stallId) desiredStatus.set(e.stallId, e.lane === "dcfc" || e.lane === "l2" ? "charging" : "servicing");
        continue;
      }
      if (e.vstatus !== "departing") {
        // ── DEPART GATE (3 of 5): THE DEPARTURE LAUNCH ─────────────────────
        // Flip the status FIRST — that is what ends the charge session and starts
        // the demate on both evaluations of the arm cycle — then refuse to launch
        // while the arm is still on the car. A held departer takes the same path
        // as one waiting for a departure slot: parked, stall claim kept, queued.
        e.vstatus = "departing";
        e.departFor = 0;
        if (activeDeparting < MAX_ACTIVE_DEPARTING && this.armReleases(e)) {
          activeDeparting++;
          this.startDeparture(id, e);
        } else {
          // wait for a slot. A PARKED car waits in place (stall claim kept).
          // A MID-TAXI car must NOT be frozen at its mid-turn pose (that made
          // diagonal statues between stalls) — it keeps its route, finishes
          // the pull-in, parks, and departs when the queue releases it.
          if (!e.tracker) {
            e.reverse = null;
            e.car.speed = 0;
          }
          // a waiting departer still SITS on its stall — keep it painted
          // occupied (was: green "available" under a parked car, gap G6)
          if (e.stallId) desiredStatus.set(e.stallId, "occupied");
          this.departQueue.push(id);
        }
      }
    }

    // stall statuses — queued departers still SIT on their stalls (repaint every
    // poll, gap G6); twin-faulted stalls WIN over everything (gap G2).
    for (const qid of this.departQueue) {
      const qe = this.entries.get(qid);
      if (qe && !qe.tracker && qe.stallId) desiredStatus.set(qe.stallId, "occupied");
    }
    for (const s of stalls) {
      // a stuck door's post keeps the car inside it painted as occupied (0859); empty, it reads offline like a fault
      const keepCar = twinDown.get(s.id)?.kind === "door" && desiredStatus.get(s.id) === "occupied";
      const want: StallStatus = twinFaulted.has(s.id) && !keepCar ? "offline" : (desiredStatus.get(s.id) ?? "available");
      if (s.status !== want) depot.setStallStatus(s.id, want);
      // …and WHY, for the plan's FAULT tag, the 3D beacon and the tooltip. Written
      // only on a change, like the status: a store write re-renders every stall.
      const down = twinDown.get(s.id) ?? null;
      if (!sameDown(s.down, down)) depot.setStallDown(s.id, down);
    }

    this.primed = true; // initial placement done — newcomers drive in from here on
    this.flush();
  }

  private loop = (ts: number) => {
    this.step(ts);
    this.rafId = requestAnimationFrame(this.loop);
  };

  /** Advance motion by the real elapsed time since the last step. Driven by both
   *  the rAF loop (smooth 60fps when visible) and the setInterval fallback (when
   *  hidden). dt-from-timestamp + the <=0 guard make overlapping fires harmless. */
  private step(ts: number) {
    // Operator hold: keep the clock rolling forward but integrate nothing, so
    // every car stops dead the frame Pause is pressed and no dt accumulates.
    if (this.paused) {
      this.last = ts;
      return;
    }
    if (this.last === null) {
      this.last = ts;
      return;
    }
    const dt = Math.min(ts - this.last, 100) / 1000;
    if (dt <= 0) return;
    this.last = ts;

    // VIEW MULTIPLIER (founder spec 2026-07-25: 1x is true 1:1, 2-3x for a livelier
    // demo; the ceiling is now the backend's own, MAX_VIEW_MULT — see there).
    //
    // Applied as N FIXED SUB-STEPS rather than one big dt. RailFlow samples the lane at
    // SAMPLE=2 units; at MAX_SPEED=8 u/s a single 3x dt can advance a car far enough to
    // step THROUGH a body before the leader scan sees it. Sub-stepping preserves the
    // car-following and turn-radius maths for free. ceil(mult) steps keep every
    // sub-step at or below the frame's own dt — the regime a 1x frame runs in —
    // at any multiplier (the old min(6, …) was only ever reached above 3x).
    const mult = this.viewMult;
    if (mult <= 1.0001) { this.tickMotion(dt); return; }
    const steps = Math.ceil(mult);
    const sub = (dt * mult) / steps;
    for (let i = 0; i < steps; i++) this.tickMotion(sub);
  }

  /** One physical motion step of `dt` seconds. Public for unit testing. */
  tickMotion(dt: number) {
    // Single chokepoint for ALL motion: guarding here (not just in step) means
    // no caller — loop, interval, or test — can advance a held depot.
    if (this.paused) return;
    // The depot clock advances HERE, not in reconcile: tickMotion runs every
    // frame whether or not a car moved, so a fully parked depot still has a
    // running clock (an arm mid-mate on a stationary car must not freeze), and
    // a PAUSED depot freezes the clock with everything else via the guard above.
    this.publishSimClock();
    // …and so do the OTTO-CHARGE ARMS, for the same reason: an arm mid-demate on
    // a stationary car must keep retracting, and the depart gate below is only as
    // current as the sessions behind it. Stepped BEFORE any car is moved, so no
    // car can be released against a stale phase.
    this.stepArms();
    // every physical body on the lot, one entry each — rail cars project these
    // onto their own forward windows (RailFlow); `moving` is kept only for the
    // reverse maneuver's rear-clearance check.
    const bodies: RailBody[] = [];
    const moving: MovingCar[] = [];
    // each car's own body (not its stand-ins), so its waitsOn can be brought up to date as soon as it has stepped
    const ownBody = new Map<string, RailBody>();
    for (const [id, e] of this.entries) {
      // heading + moving flag let a rail car ignore ONCOMING/crossing traffic as
      // a leader (real crossings are serialized by the junctions) — kills the
      // pass-freeze + ingress pileup. A tracker means the car is taxiing.
      const own: RailBody = {
        id, x: e.car.x, y: e.car.y, heading: e.car.heading, moving: !!e.tracker,
        speed: e.tracker ? e.tracker.v : 0, reversing: !!e.reverse,
        waitsOn: e.tracker && e.tracker.v < 0.3 ? e.tracker.limiterId ?? null : null,
      };
      bodies.push(own);
      ownBody.set(id, own);
      // A committed charger back-out also STANDS WHERE IT WILL FINISH. Its swing
      // reaches the gap lane only near the end, so a car driving up the lane saw
      // nothing in its path until the tail was already beside it (busy_day replay,
      // the mass egress at frame 30: two cars driven into neighbours' swings).
      // Published at the finishing spot, facing up the lane — and across the south
      // collector when the swing ends in it — the back-out is a stopped car traffic
      // queues behind (backOutClaims). The replay measures real positions, never this.
      if (e.reverse?.charger && e.reverse.committed && e.reverse.end) {
        bodies.push(...this.backOutClaims(id, e.reverse.end));
      }
      // …and a committed STAGING back-out stands where it will finish, on every lane
      // its finished body will stand across, and so does the car at its cusp until it
      // has driven clear (streamClaims).
      if (e.reverse && !e.reverse.charger && e.reverse.committed && e.reverse.end) {
        bodies.push(...this.backOutStreamClaims(id, e));
      }
      if (e.cuspClaims) {
        if (e.tracker && e.tracker.s < CUSP_CLAIM_S) bodies.push(...this.streamClaims(id, e.car.pose));
        else e.cuspClaims = false;
      }
      moving.push({ id, pose: e.car.pose, speed: e.car.speed });
    }

    let changed = false;
    const remove: string[] = [];
    for (const [id, e] of this.entries) {
      if (e.reverse) {
        // BACK-OUT maneuver: reverse on a fixed arc (nose swings toward the route)
        // with a rear-clearance hold — never backs into passing traffic. The hold
        // is TIMED: two cars backing toward each other (or a stopped queue behind)
        // would otherwise hold each other forever — after REVERSE_HOLD_MAX the car
        // gives up the back-out and drives forward from wherever it is instead.
        const rearPose = { x: e.car.x, y: e.car.y, heading: wrapAngle(e.car.heading + Math.PI) };
        const rear = findLeader({ id, pose: rearPose, speed: 0 }, moving, 2.6, 12);
        // LOOK BEFORE BACKING INTO A LANE: the rear check only sees what is behind
        // the car now, and a staging back-out swings its tail round to point up the
        // aisle it is joining. Until the car is committed it also waits while
        // traffic in that aisle is bearing down on where the back-out will end.
        // Measured on the live burst without it: a car finished its back-out
        // 2.9u in front of a car already admitted to the SE junction.
        const laneBusy = !e.reverse.committed && e.reverse.end
          ? this.laneTrafficToward(id, e.reverse.end, bodies)
            || (e.reverse.charger
              ? this.chargerBackOutBlocked(id, e, bodies)
              : this.stagingBackOutBlocked(id, e) || this.sweepOccupied(e)
                || this.claimedTrafficComing(id, this.backOutStreamClaims(id, e), bodies))
          : false;
        if (!laneBusy && e.reverse.end && !e.reverse.committed) {
          e.reverse.committed = true;
          // publish it NOW, not next tick: a merge processed later in this same
          // tick must already see the back-out it would otherwise commit into
          if (e.reverse.charger) bodies.push(...this.backOutClaims(id, e.reverse.end));
          else bodies.push(...this.backOutStreamClaims(id, e));
        }
        // Waiting for a gap in the aisle is not being stuck: only a blocked REAR runs
        // the REVERSE_HOLD_MAX give-up, whose answer — drive forward from here — is
        // into the back of the stall for a car still parked nose-in. (Letting one of
        // two back-outs that meet tail to tail ignore the other was tried and is
        // wrong: a reverse is kinematic, so it backed straight through the car
        // waiting for it — live burst overlap 75 -> 918.)
        const rearBlocked = rear.gap < 6;
        const blocked = rearBlocked || laneBusy;
        let done = false;
        if (rearBlocked) {
          e.holdFor += dt;
          if (e.holdFor > REVERSE_HOLD_MAX) done = true;
        } else e.holdFor = 0;
        if (!done) {
          const vRev = blocked ? 0 : -e.car.params.maxReverseSpeed * 0.8;
          // straight first: the nose is still between the neighbours, and turning
          // the wheel now swings it into them
          const straight = (e.reverse.straight ?? 0) > 0;
          e.car.step(dt, vRev, straight ? 0 : e.reverse.steer);
          const moved = Math.abs(e.car.speed) * dt;
          if (straight) e.reverse.straight! -= moved;
          else e.reverse.remaining -= moved;
          if (e.reverse.remaining <= 0 && !((e.reverse.straight ?? 0) > 0)) done = true;
        }
        if (done) {
          // cusp: the rail must start from the ACTUAL post-maneuver pose —
          // rebuild it now (building it earlier would teleport the car back) —
          // and it must start the way the car now FACES. The nearest-node route
          // this used to take could begin behind the car or back through the
          // stall row it had just left.
          const wasCharger = !!e.reverse.charger;
          e.reverse = null;
          e.car.steer = 0;
          e.holdFor = 0;
          // A charger back-out finishes facing north ON its gap lane's centreline — the
          // line every charger car in that lane drives (routeToStall's stall entries).
          // It rides that line to the north collector, joining traffic where it
          // stands. Routed from here by the graph instead, it drove the lane's
          // right-offset line, 3.2u east — side by side with, and grazing, the charger
          // cars on the centreline.
          //
          // Where it meets the collector: see chargerExitRail.
          const next = wasCharger ? this.chargerExitRail(e) : this.rebuildRail(e, undefined, true, true);
          if (next) e.tracker = next;
          e.cuspClaims = !wasCharger && !!next;
        }
        changed = true;
        continue;
      }
      // a QUEUED departer (waiting parked for a departure slot) still ages out:
      // the backend already dropped it, so it never lingers past the TTL.
      if (!e.tracker && e.vstatus === "departing") {
        e.departFor += dt;
        // ── DEPART GATE (4 of 5): THE TTL FORCED LAUNCH ──────────────────────
        // TOTALITY. This door is only reachable after DEPART_TTL (90 s) of
        // waiting parked, and armGate's own HOLD_CAP_S (60 sim-seconds) frees a
        // car before then, so it should never be the binding constraint — but a
        // gate enforced on four doors out of five is not a gate.
        if (e.departFor > DEPART_TTL && this.armReleases(e)) {
          // TTL while queued: DRIVE OUT (cap-exempt) instead of vanishing in
          // place on a stall (gap G6). Bounded second life: the tracked-departer
          // TTL below still despawns it if the egress stays jammed.
          this.startDeparture(id, e);
          e.departFor = DEPART_TTL * 0.5;
          changed = true;
        }
        continue;
      }
      if (e.tracker) {
        // RAILS: the car IS at its route's arc position — pose comes from the
        // polyline (tangent heading), speed from IDM against every body
        // projected onto MY forward window, plus junction admission and
        // charger-column mouth locks (see RailFlow). Lane discipline and
        // no-overlap are STRUCTURAL: a rail car cannot leave its lane or pass
        // through a body. No steering heuristics, no deadlock ladder.
        if (e.vstatus === "departing") {
          e.departFor += dt;
          if (e.departFor > DEPART_TTL) {
            remove.push(id); // cork insurance: a departer NEVER outlives its TTL
            continue;
          }
        }
        // T4: pace this car so it ARRIVES when OTTO-Q's leg says it should. A
        // ceiling only — traffic, junctions and the mouth lock still clamp below.
        e.tracker.vCap = this.contractPace(id, e.tracker);
        const rail = e.tracker;
        const pose = stepRail(id, rail, dt, bodies, this.locks);
        // WHO WAITS ON WHOM, AS OF NOW. waitsOn was published before any car moved this step, so two cars that began
        // waiting on each other in the same step each read the other as not waiting, and both waited a step: a
        // one-step junction cycle (fresh0922 @8x, two south-row cusps once the south collector was centred,
        // 2026-11-18). A car stepped later in the step reads this car's wait as it now stands.
        const own = ownBody.get(id);
        if (own) own.waitsOn = rail.v < 0.3 ? rail.limiterId ?? null : null;
        changed = true;
        if (pose) {
          e.car.x = pose.x;
          e.car.y = pose.y;
          // rate-limit the heading toward the rail tangent so a sharp corner
          // vertex reads as a turn, not a one-frame snap (position is exact).
          //
          // DOCK BLEND: when a rail's last leg does not already point the way the
          // car parks, the turn to the parked heading is taken while the car is
          // still MOVING: over the final DOCK_BLEND units the aim rotates from the
          // rail tangent to the stall heading (0.157 rad/u for a 90° dock, well
          // inside the speed-scaled yaw budget above). Left to the parked branch
          // below it was taken at a dead stop — the body spinning about its own
          // centre on the stall, the founder's "back bumper slides". Charger stalls
          // used to need it most (a 16u SIDESTEP off the gap lane into a stall
          // parked nose-north); every charger stall is entered nose first now,
          // along its own 60° axis, on a last leg that already points the way it
          // parks, so arrivesAligned skips the blend for them.
          let aim = pose.heading;
          const dock = e.dest?.kind === "stall" ? e.dest.heading : null;
          if (dock != null && !arrivesAligned(e.tracker, dock)) {
            const rem = e.tracker.total - e.tracker.s;
            if (rem < DOCK_BLEND) {
              const t = Math.min(1, Math.max(0, 1 - rem / DOCK_BLEND));
              aim = wrapAngle(pose.heading + wrapAngle(dock - pose.heading) * t);
            }
          }
          e.car.heading = easeHeading(e.car.heading, aim, dt, e.tracker.v);
          e.car.speed = e.tracker.v;
          // watchdog: stationary far too long (a dead body ON the lane, a stale
          // lock) → drop my locks and re-route from the current pose. Bounded
          // self-heal; never creeps, never phases through anything.
          if (e.tracker.stationaryFor > 45) {
            this.locks.releaseAll(id);
            // re-routed the way the car points, and opened on its heading: from the
            // nearest node, the new rail could start anywhere round the car, and a
            // stuck car is exactly the one with other cars round it
            const next = this.rebuildRail(e, undefined, true);
            if (next) e.tracker = next;
            e.tracker.stationaryFor = 0;
          }
        } else {
          // ARRIVED at the rail end
          this.locks.releaseAll(id);
          if (e.vstatus === "departing" && !this.departQueue.includes(id)) {
            remove.push(id);
          } else {
            // snap EXACTLY to the stall pose — a car never overshoots; queued
            // departers wait PARKED at their stall for a launch slot.
            if (e.stallId) {
              const st = useDepotStore.getState().stalls.find((s) => s.id === e.stallId);
              if (st) { e.car.x = st.position.x; e.car.y = st.position.y; }
            }
            // The dock blend above already swung the body to the stall heading
            // WHILE IT WAS MOVING, so what is left here is at most a couple of
            // degrees. Settle it exactly: the OTTO-CHARGE ARM aims at a flank
            // plane derived from this heading, so a parked car has to be exactly
            // on it — and it must not be finished by rotating a stopped car.
            e.car.heading = e.stallHeading;
            e.car.speed = 0;
            e.car.steer = 0;
            e.tracker = null;
            e.reverse = null;
            // COMMIT-AND-HOLD: a car that just docked at a SERVICE stall starts
            // its visible dwell clock now — the charge/wash is SEEN before any
            // downstream flip can move it (guarded in reconcile).
            if (isServiceLane(e.lane)) {
              if (e.playback === "enroute") e.playback = "docked";
              // The dwell CLOCK is the anchor serviceWindow() clamps OTTO-Q's
              // start forward to, and it now outlives `playback` (the window is
              // gated on the pose, not on the visibility state). Stamp it on any
              // arrival at a service stall that does not already have one — the
              // residue re-rail can bring a car back to its stall with playback
              // already past "enroute", and that car still needs an anchor or it
              // would publish no window at all. A car that already has one keeps
              // it: the first time it docked here is the honest arrival instant.
              if (e.dwellStartMs == null) e.dwellStartMs = performance.now();
            }
            // OTTO-Q ARRIVAL REPORT. The command asked for a stall by a
            // deadline; the car has now physically reached one. Report the
            // truth either way — arriving at a DIFFERENT stall than commanded
            // is a completed drive but a failed instruction, and the ledger
            // must show which.
            const order = this.commanded.get(id);
            if (order && !order.arrived) {
              const onTarget = e.stallId === order.renderStallId;
              const transit_s = (performance.now() - order.acceptedAtMs) / 1000;
              order.arrived = true;
              this.motionOutcomes.push({
                command_id: order.command_id,
                vehicle_id: id,
                status: onTarget ? "completed" : "rejected",
                transit_s: Math.round(transit_s * 10) / 10,
                reason: onTarget
                  ? null
                  : order.laneMismatch ??
                    `vehicle docked at ${e.stallId} instead of the commanded ${order.renderStallId}`,
              });
              // ALWAYS drop the order once it has resolved, on-target or not.
              //
              // It used to be deleted only on success, so a command already
              // closed as `rejected` in the L0 ledger stayed in this map and
              // went on overriding the twin's own stall pick — past its own
              // window, with no further report, because `arrived` was already
              // true. On the mainline gate-assignment flow that fired routinely:
              // the advisor targets vehicles at the gate, whose lane never
              // contains the commanded charger stall, so the first arrival
              // always mismatched and the dead order then steered the car.
              //
              // A resolved command is finished. It does not get to keep driving.
              this.commanded.delete(id);
            }
          }
        }
      } else {
        // PARKED: hold position AND hold heading. A stopped car has no yaw
        // budget — this branch used to keep easing the heading toward the stall
        // at up to 3 rad/s with the wheels stationary, which was 234 of the
        // fixture's motion steps spent rotating a body that had translated less
        // than 0.001u (measured on origin/main @ 22ec3f6; 0 in this tree — see
        // MAX_TURN_RATE at the top of this file for the full probe). The
        // rotation now happens on the dock blend above, while the car is still
        // moving, and the arrival settles it exactly.
        if (e.car.speed !== 0) { e.car.speed = 0; changed = true; }
      }
    }
    for (const id of remove) {
      // A despawn with a live order must not leave that command dangling in the
      // bus ledger forever — close it with the reason it can no longer be met.
      const order = this.commanded.get(id);
      if (order && !order.arrived) {
        this.motionOutcomes.push({
          command_id: order.command_id,
          vehicle_id: id,
          status: "rejected",
          transit_s: Math.round(((performance.now() - order.acceptedAtMs) / 1000) * 10) / 10,
          reason: "vehicle left the depot before reaching the commanded stall",
        });
      }
      this.commanded.delete(id);
      this.ledger.release(id);
      this.locks.releaseAll(id);
      this.entries.delete(id);
      poseStore.delete(id);
      changed = true;
    }
    // top up the departure packet: as active departers reach the egress (or age
    // out), release the next queued ones so a deploy wave drains continuously
    // without ever saturating the perimeter road.
    if (this.departQueue.length) {
      let active = 0;
      for (const [, e] of this.entries) {
        if (e.vstatus === "departing" && e.tracker) active++;
      }
      const stillDriving: string[] = [];
      while (active < MAX_ACTIVE_DEPARTING && this.departQueue.length) {
        const id = this.departQueue.shift()!;
        const e = this.entries.get(id);
        // skip ids that despawned or were re-adopted by the backend since queuing
        if (!e || e.vstatus !== "departing") continue;
        // a queued car still finishing its pull-in stays queued until parked
        if (e.tracker) { stillDriving.push(id); continue; }
        // ── DEPART GATE (5 of 5): THE QUEUE DRAIN ────────────────────────
        // The queue is drained here, not in reconcile, so this is a door out of
        // a stall in its own right and it needs the same lock. Stays queued —
        // it does not lose its place — until its arm reports clear.
        if (!this.armReleases(e)) { stillDriving.push(id); continue; }
        this.startDeparture(id, e);
        active++;
        changed = true;
      }
      this.departQueue.push(...stillDriving);
    }
    if (changed) this.flush();
  }

  private flush() {
    // (1) live poses → the mutable channel EVERY tick (no React, no allocation).
    // The renderers read these imperatively in their own frame loop.
    let key = "";
    // The service window is part of the ROSTER, so it must also be part of the
    // fingerprint. Without it, a car that was already in the roster (unchanged
    // status/stall/SoC) acquires its window silently and the early-return below
    // drops the whole push — the arm would go on waiting for a clock that had
    // already been computed. Resolved once here and reused for the roster.
    const windows = new Map<string, { start: number; duration: number } | null>();
    for (const [id, e] of this.entries) {
      poseStore.set(id, e.car.x, e.car.y, e.car.heading);
      const w = this.serviceWindow(e);
      windows.set(id, w);
      // SoC at FULL resolution. This used to bucket to 5% (Math.round(e.soc / 5)) to
      // avoid invalidating the roster on per-percent churn — but the roster gate is what
      // decides whether React ever SEES a new SoC, so bucketing here froze the number the
      // operator reads. FOUNDER-OBSERVED: "the state of charge never increases"; measured
      // on run 7d8da1ca a charging car gained 6.2 points in 3.7 real minutes, which is at
      // most ONE visible step, and often none. The 3D badge memo downstream had a matching
      // 5-point comparator, so fixing that alone changed nothing — this gate binds first.
      //
      // The churn it guarded against cannot actually be large: vehicles.current_soc is an
      // INTEGER column in otto-q-core, so a car can move the key by at most one step per
      // whole percentage point — roughly one roster push per car per several ticks, not
      // per poll. Movement still never re-renders: position comes from poseStore, which is
      // written above and deliberately not part of this key.
      key += `${id}:${e.vstatus}:${e.stallId ?? ""}:${Math.round(e.soc)}`;
      key += `:${w ? `${Math.round(w.start)}/${Math.round(w.duration)}` : ""};`;
    }
    // (2) the React roster → only when the SET / status / stall / soc changes,
    // so movement never triggers a re-render.
    if (key === this.lastRosterKey) return;
    this.lastRosterKey = key;
    const arr: Vehicle[] = [];
    for (const [id, e] of this.entries) {
      const w = windows.get(id) ?? null;
      arr.push({
        id, label: e.avId ? (e.make ? `${e.avId} · ${e.make}` : e.avId) : undefined,
        type: "fleet", oem: e.oem, priority: 5,
        batteryCapacity: 100, currentSoC: e.soc, targetSoC: 100,
        status: e.vstatus, assignedStall: e.stallId, serviceQueue: [], currentServiceIndex: 0,
        // OTTO-Q's dwell window, in the same seconds-of-day frame as the store's
        // simTime. Null when the wire carried no window for this dock — the arm
        // then stays home instead of animating against a fabricated clock.
        serviceStartTime: w ? w.start : null,
        serviceDuration: w ? w.duration : null,
        arrivalTime: 0,
        position: { x: e.car.x, y: e.car.y }, heading: e.car.heading,
        targetPosition: null, waypoints: [],
      });
    }
    const store = useVehicleStore.getState();
    store.setVehicles(arr);
    store.setQueueDepth(arr.filter((v) => v.status === "queued").length);
  }
}

export const twinMotionDriver = new TwinMotionDriver();

// dev-only debug handle: HMR can leave module duplicates, so console/tooling
// probes must reach the instance the APP is actually driving.
if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as Record<string, unknown>).__twinDriver = twinMotionDriver;
}
