# AGENTS.md — ottoyarddepot-sim (OTTO-TWIN)

**This repo is OTTO-TWIN's cockpit and renderer** — the digital twin of an OTTOYARD depot, plus the
operator console that starts and stops simulation runs.

## What the twin is for

It is not a demo animation. It is a **world generator** whose job is to manufacture maximally real,
maximally *random* conditions so that OTTO-Q can be proven to handle them. The founder's framing:
**almost a video game — a 4K, hyper-realistic world model.** The realism is the *proof surface* for
the intelligence layer. If a viewer can watch a vehicle arrive, take an assigned lane, pull into a
specific stall, dwell for a physically sensible time, and leave — and every movement traces back to a
decision OTTO-Q made and can justify — the intelligence is **visible, not asserted.**

**The swap test is the pitch:** unplug the twin, plug in a real depot's telemetry, and OTTO-Q cannot
tell the difference. **If you build a code path that only works because this is a simulation, you
have broken the pitch.**

## The clean split

The twin owns **discrete truth** (which stall, which state, what time). The renderer owns **only
interpolation.** Zero world logic client-side.

## The Power tab (2026-11-11)

The cockpit's Power tab draws the depot's electrical one-line from otto-q-core 0810 (`ottoq_power_one_line`): the
13.8 kV service, seven transformers with their load and winding temperature, thirty posts, and a control that trips a
whole transformer through `otto-twin-control` (`inject_fault`, kind `power_zone`). Read `docs/POWER-ONE-LINE.md` first.
Two lines never leave the page: every size is what is installed and limits no car (otto-q-core rule 13), and the
right-size sentence is one run's reading, never a change. The browser computes sums and words only. The 3D yard draws
the seven units in the electrical yard (`sitePlan.TX_YARD`, `BESS_YARD`, since 2026-11-11). Each post is a whole charger
fed straight from its transformer, and each feed's length is measured in `src/lib/siteFeeders.ts`. Since otto-q-core 0840
(2026-11-16), TX-AUX also feeds each canopy's board (kind `canopy_board`): the diagram draws the three as one box
(`leavesOf` in `powerOneLine.ts`, so TX-AUX keeps four rows), and TX-AUX's card lists each load.

## Landmines specific to this repo

- **1 plan unit = 0.4785 m = 1.57 ft.** `src/lib/sitePlan.ts` is drawn to real dimensions and the 3D
  frame is **1:1 with plan units, no scale factor**. ⚠️ A *different* yardstick (1.5699 ft/unit)
  exists in the site-plan export — mixing them caused a 1.57× outage.
- **The lane network is founder-locked.** Charging lanes stay **all northbound**; perimeter avenues
  stay **two-way divided**; gates stay **enter east / exit west**. Chase chose all three explicitly.
  Do not "improve" them.
- **Lane paint is generated from the LaneGraph, never hand-drawn** — so painted right-of-way can
  never drift from routed motion. Both renderers once carried hand-drawn arrows that *contradicted
  the actual rules*. Do not reintroduce them.
- **Measure oriented body overlap** (the 4.0 × 9.8 box actually drawn), **never centre distance** —
  perimeter stalls are pitched 5.7u apart, so a distance test flags every pair of parked neighbours
  and once reported **31 phantom collisions**.
- **Sample during motion, not after the scene settles.** And **replay the captured fixture**
  (`src/engine/__fixtures__/twinRun.busyday.json` + `replay.ts`), not a live run — these bugs are
  intermittent and a frozen recording makes a fix falsifiable.
- **Measured worse, do not re-propose:** correcting the parked heading (305 → **378**) · enabling
  `separationSteer` (its radius 5.5 exceeds the 4.8u opposing-lane separation — **it would
  manufacture the head-on swerve**) · letting two tail-to-tail back-outs pass each other by id (a
  reverse is kinematic; it backs straight through the waiting car) · admitting junctions 20u apart as
  a pair · sizing staging back-outs to the aisle depth (all measured 2026-09-22; see below).
  ⚠️ The old line "routing cars onto the parking access aisle before departing (305 → 728)" was
  **superseded on 2026-09-22**: that measurement routed the car on from the NEAREST graph node after
  the back-out. With the back-out joining the aisle lane ahead of the nose it measures better, and it
  is what stops cars wedging (see `TwinMotionDriver.flow.test.ts`).
- **Traffic flow (2026-09-22) — read before touching exits, junctions or lane offsets:**
  - A parked car leaves by an **exit manoeuvre**, never a straight line to the nearest node: charger
    cars back out onto their one-way northbound gap lane (`chargerBackOut`, since 2026-09-28; they
    used to sidestep into it), staging cars back out and join the aisle ahead of the nose
    (`backOutFrom` + `LaneGraph.routeFacing`). The nearest-node exit drove cars into their parked
    neighbours and wedged them for the rest of a run.
  - Junctions admit **compatible movements** together (`RailLocks`, `movementsConflict`); the old
    one-car-per-node lock serialised the opposing stream of every divided road.
  - `offsetRight` takes **miter** joins. That moved right-turn paths 5.7u from their node, so
    `NODE_MATCH` is 7 — shrink it and right-turners stop registering junctions.
  - `contractPace` converts the leg's SIM deadline into MOTION time (`viewMult / speed_x`). The two
    clocks agree up to `MAX_VIEW_MULT`; they differ only above it. Floored at a walk (`MIN_PACE`).
  - Twin stalls map to renderer stalls **by position** (`setTwinStallMap`, `planFromDbFeet`). The code
    mapping drew 113 of 113 staging stalls in the wrong run slot.
  - Replays run on a **simulated clock** (`replay.ts`, `flowReplay.ts`). On the real clock the 12 s
    dwell floor never expires inside a replay and no car ever leaves a charger.
  - A wait that comes back round is a **deadlock, not a queue**: junction admission and merge gap
    acceptance follow the `waitsOn` chain (`waitsOnMe`, up to 6 cars). A fresh start
    (`twinRun.fresh0922.json`) had a four-car loop at Ts / Sg3 that only the 45 s watchdog broke.
  - **Motion follows playback up to 8x** (`MAX_VIEW_MULT`, the backend's own playback clamp). It was
    capped at 3x while play went to 8x, so a dispatch wave left the stalls at 8x, drained at 3x, and
    the picture ran behind the twin. Lifted 2026-09-22 on Chase's call ("as long as everything works
    and nothing is sacrificed"): on every capture stopped time, stuck cars and overlap on screen
    measured better or equal, and cars behind their OTTO-Q leg halved. When you compare flow
    across multipliers, use `overlapRate` and `viewer` (pairs on screen per poll), never the raw
    overlap count: samples are per MOTION second, so 8x motion holds 8/3 as many per wall window.
  - **Every drawn rate is a rate of the world, so it scales with the playback speed (2026-11-11).** Chase: *"if 3x is
    selected, robots, cars, etc should move that quickly. Same with 5x, or 8x, or 1x."* The cars (`viewMult`) and the
    robots' cycles (`simNow`) already ran on the sim clock, and the engine keeps to it: run `54c0d20f` at 8x advanced
    8.00 and 7.95 sim seconds per real second (two 5-minute windows of its event feed, read 2026-11-11). What did not
    scale was DRAWN: the 3D charge arm's servo limit and the wash brushes' spin counted real seconds, so above about 4x
    the arm trailed its own cycle. Both now use `twinMotionDriver.playbackSpeed()` (`armMotion.servoDt`,
    `armSpeed.test.ts`). A new drawn rate reads that speed too. Never count real seconds for a thing in the yard.
    The speed on screen is the RUN's (`snapshot.run.speed_x`), not the slider's: the yard speeds up when the engine
    does, so the picture never runs ahead of the world.
- **Corners and docking (2026-09-28) — read before touching `roundCorners`, `routeToStall` or the dock blend:**
  - **Built things live in `src/lib/structurePlan.ts`** (walls, doors, lifts, wash gantries, canopy and
    carport columns, bollards, charger cabinets). The renderer draws from it and
    `structureClearance.replay.test.ts` drives every recorded car against it: add a solid there, never
    only in a component, or the clearance test cannot see it.
  - A corner takes the **widest cut in `WIDE_CUTS` (up to 2.4u, R 5.8u at 90°) whose swept body
    clears every structure and parked-car footprint by 0.4u** (`setCornerObstacles`), else the old
    1.2u. Fillet legs are measured between REAL corners (`dropCollinear`), and junction membership
    reads the ROUTED path as well as the rounded rail — without that, a wider right-turn arc leaves
    `NODE_MATCH` and the car stops registering the junction.
  - **Every charger stall is ANGLED 60° to its gap lane (founder's call, 2026-09-28)**, leaning the
    way the lane runs: `sitePlan.chargingStalls` bearing 60 (west column, noses north-east) / 300
    (east column, north-west), `CHARGER_STALL_ANGLE`, one frame helper (`chargerStallFrame`). A
    perpendicular head-in layout was built first and **rejected on sight** (*"This looks horizontal
    pull-in/parking which is not viable"*) — do not re-propose it. A car rides its northbound lane to
    where the stall's own axis crosses it (`chargerTurnIn`, 9.2–9.5u south of the stall), turns 60° in
    at R = 11u and drives in nose first; it leaves by **backing out** (`chargerBackOut`, solved for any
    bearing by `chargerBackOutStraight`: 12.1–12.7u straight back along the axis, then a full-lock 60°
    swing to face north on the lane's centreline, ~16u south of the stall — the arc it came in on,
    backwards) and rides that centreline to the north collector. The wheel is put over half a
    steering ramp early (`rampLag`) so it lands on the centreline within ~0.1u.
  - **The rows MOVED to make that possible; the columns did not.** A 60° car needs ~15.6u of straight
    lane south of its stall to turn in, and a car arriving along the south collector's westbound
    stream (y 168.8) needs ~5.8u more to turn onto the lane at all. At the old rows the southernmost
    L2 stalls' axes met their lane SOUTH of that stream — unreachable — and their back-outs ended with
    the tail at y 181, across the collector. So DCFC went 16 → 14u pitch (rows 88..144, both columns
    level) and L2 10.6 / 11 → 8.4u (`L2_ROW_PITCH`; east column half a pitch behind the west, so the
    noses interleave across the spine). Every stall keeps its x, code and count; `buildLayoutSeed`
    writes the rows and otto-q-core migration 0561 moves `public.stalls`. Until the database carries
    them, charger stalls map **by column and rank** (`setTwinStallMap`, before position): nearest
    position is WORSE than nothing across a re-pitch (old L2 row 117.7 lies 1.8u from new row 119.5,
    one rank off). The reservation glow reads the driver's map (`rendererStallFor`) for the same reason.
  - Neighbours share one stretch of lane — and lane AB takes back-outs from BOTH sides, the DCFC east
    column and canopy B's L2 west column — so a back-out waits (`chargerBackOutBlocked`) for (a) a
    neighbour's back-out under way, (b) a car standing anywhere its swing sweeps
    (`CHARGER_BACKOUT_SWEEP_AHEAD`), (c) a moving car near its finish, (d) a car about to merge there,
    and (e) south-collector traffic if the tail would reach the collector. No stall's does any more
    (measured with the canopies spread, 2026-12-03: the nearest tail stops 1.24u short of the westbound stream at the
    30-post build and 0.54u short as built, with L2, against 6.43u and 5.73u on main before the spread: a back-out
    into a widened gap reverses 11u further); (e) stays, tested with a hand-moved finish. Once
    committed it is published where it will finish (`backOutClaims`). At the cusp the centreline lead
    stops ONE LANE OFFSET short of the north collector's junction: ending on the node, the graph route
    dropped it as a duplicate and drew a 3.2u drift across ~47u of collector (test E: 227 contacts → 0).
  - **Solids are oriented boxes now** (`structurePlan.OBox`, `boxGap`, `bodyHitsBox`, `parkedBox`):
    an angled car or cabinet's axis-aligned bounds are 10.5 x 8.4u for a 9.8 x 4.0 body, and would
    put phantom solids over the lane and the next stall. `RailFlow.setCornerObstacles` takes them; the
    layout guard (`checkLayoutGeometry.mjs`) measures stall footprints as turned rectangles (SAT);
    the seed caps an angled stall's width at the pitch square to the car and its depth at the canopy
    spine (`chargerDepthCap`), and refuses rather than trims if an angled stall ever clips.
  - **Chargers stand on the car's charge-port flank** (the south-side flank: the car's right on a
    west column, its left on an east column, `depotPlacement.portFlank`), turned with the car. The
    OTTO-CHARGE ARM's pedestal is abeam the car's centre `PEDESTAL_OFFSET_PU` off the centreline
    (`pedestalPlanPoint`), the cabinet `CABINET_BACKSET_PU` behind it; `placeArm` yaws the arm so its
    +Z runs pedestal → car. In the ARM's own frame nothing changed (same standoff, service window,
    clearance sweep; `portInArmFrame`'s `x = -toward * along` holds at every bearing).
    `depotIntegration.test.ts` asserts the IK target and the port ring `Vehicle3D` draws are one
    world point. **The arm and its DCFC cabinet are ONE unit** (founder, 2026-09-30: the arms were
    "floating beside the hardware cabinets"): a riser carries the arm's mount plate from the pad and a
    cable trunk joins it to the cabinet face (`cabinetEnvelope.ARM_MOUNT_PU`, `mountSolidInArmFrame`),
    all on one pad (`depotPlacement.chargerPad`, which the 3D field, the 2D plan and the car solids
    share). J1 did not move: nothing stands above the plate's underside, and `cabinetClearance.test.ts`
    keeps every moving link 0.36 m clear of it through stow, approach, mate and the transit between.
    An L2 post stands beside the car's front quarter (`L2_POST_ALONG_PU`,
    `L2_POST_LATERAL_PU`), clear of the spine, and is fed from below (no conduit drop). ONE placement
    (`depotPlacement.chargerCabinet`) feeds ChargingField, the 2D plan and the solids. Canopy spine
    columns clear every cabinet and every parked car's BODY (`canopyColumnYs`).
  - Ratchets: `turnRadius.replay.test.ts` (share of turning at R < 5u, crab, spin), docking test D
    (0 contacts, DCFC and L2, pulling in between parked neighbours), test E (0 contacts between cars
    AND 0 against any structure solid — cabinets, posts, spine columns — filling all 40 stalls and
    backing 26 out; mutation-checked: an L2 post moved 1u toward its car reads 1636) and the traffic
    tests' 40-stall back-out finish check and south-collector case.
  - **Measured worse, do not re-propose:** a GLOBAL corner cut of 3.6 (fresh-start overlap 49 → 70,
    all in the temp-staging aisle and SE ring corner) · a right-turn cap above 2.4 (R < 5u share flat,
    overlap +7%) · routing a finished charger back-out by the graph (`routeFacing`): graph lanes ran
    3.2u right of centre, so it drove beside the charger cars on the centreline (test E 0 → 51
    contacts; the gap lanes run on their centre line since 2026-12-03, and this was not measured again)
    · ending that centreline lead ON the north collector's junction node (see above).
    (Historical, the DCFC pull-alongside layout: a 7u straight pull-in tail put the rear 0.17u into
    the next stall's car, and publishing a lean-out at its merge point cost +53 stuck samples.)
    · perpendicular (90°) head-in charger stalls — founder rejected the look, see above.
  - **Known open (pre-existing, not charger motion):** a mass egress wave bunches staging
    departers on the south-east collector (busy_day frame 30). It surfaces or moves when departure
    timing shifts; it does not involve a charger car. (Two STAGING neighbours backing out together
    was the other one: closed 2026-10-01 by `stagingBackOutBlocked`, below.)
- **Staging arrivals pull straight in (2026-10-01) — read before touching `routeToStall`'s staging
  branch or `LaneGraph.routeOff`:** founder: *"they go past their designated stall first and then
  come back to it ... It needs to immediately turn into that spot."* The staging route used to end
  at the graph node NEAREST the stall's turn-in, which was as often past the stall as short of it
  (the temp aisle is one 98u lane), so the car drove by, hairpinned and came back — the heading lag
  drew it as reversing in. `routeOff` projects the turn-in onto every lane and leaves the road
  abreast of it (a candidate must lie within `OFF_SLIP` of the lane's extent, within `OFF_REACH` of
  its lane line, and be reached within `OFF_ALIGN` of the parked heading — or a car pulls off
  sideways from the gate spur beside S2/S3); no candidate falls back to the old route. Overshoot
  went 102/299 arrivals → 0/299 over the five replays (`arrivalProbe.ts`,
  `parkDirect.replay.test.ts`). Cars now reach their stall sooner, which put two neighbours'
  back-outs into the same tick more often (busy_day +4 overlap), so a staging back-out now waits
  for a neighbour's COMMITTED back-out within `STAGING_BACKOUT_REACH` (`stagingBackOutBlocked`).
  Still a double-back, by geometry: S3's first stall (x 212) is beside the gate, nose south, so a
  car entering northbound loops on the collector to come at it from the north.
- **Spinning, collisions and the median (2026-10-06/07) — read before touching `RailFlow`'s
  openings, `LaneGraph` offsets or routing, back-outs, merges or junction stops.** Chase, watching run
  fd6ed035 (`twinRun.chase1006.json`): *"the vehicle still spin in place when they approach other
  vehicles or potential traffic jams ... making sure as vehicles approach each other they don't
  collide or pass through one another"*, and the two streams *"spaced wide enough with potential
  slight median"*.
  - **Measure with `__fixtures__/motionAudit.ts`, never by eye or by spin steps.** A spin step (turn
    at < 0.001u of travel) cannot see a pivot: a car creeping in a queue turned 143° in one unit of
    travel and was "moving". The audit counts PIVOT events (drawn heading >= 45° within 4u = p45,
    >= 90° within 9.8u = p90), each with its mechanism (cusp, corner, dock, retask, start…), oriented
    overlap by situation, structure contacts, stopped/stuck, and how every rail STARTS against the
    car's heading. `MOTION_AUDIT=1 npx vitest run src/engine/motionAudit.measure.test.ts` reports all
    seven captures (~9 min; `MOTION_AUDIT_OUT=file.json` for the events); `motionAudit.replay.test.ts`
    ratchets three windows on every verify. Founder's run, base -> now: first 30 min p45 383 -> 66,
    p90 253 -> 40, R < 5u 23.0% -> 5.5%, overlap 17 -> 5; whole 2 h 844 -> 175, 526 -> 104, overlap
    34 -> 5, structure contacts 0. Docking D/E stay 0.
  - **A rail starts the way its car points** (`RailFlow.startOnHeading`): an R 7u arc tangent to the
    heading, then a straight to the first route point it can reach within 45° of the route's own
    direction, with legs that round that corner at >= 0.8·R. It may not overlap a structure or any
    stall's footprint (`setCornerObstacles`) — an opening aimed past a U-turn cut through the car in
    S1's last stall — except what the car stands within 0.3u of and the stall the route ends in.
    **U-turns are priced** (`U_TURN_COST`, LaneGraph's search over node + came-from), and a staging
    back-out's swing is chosen by `drivenCost` (length as driven, + U_TURN_COST per hairpin and for an
    opening still > 30° off) with `swingHits`. Cusp rails starting > 60° off the car: 83 -> 2 on the
    founder's whole run.
  - **The ring is DIVIDED (founder's call):** every lane has its own offset (`LaneGraph.offsetOf`;
    aisles and one-way lanes keep `rightOffset` 3.2u, except the four gap lanes, which are driven ON their line, offset
    0, since 2026-12-03: `LaneGraph.setDriveOffset`, see the charging halls entry); the ring's two drive lines are `DIVIDED_SPAN` =
    8u apart (opposing bodies 4.0u = 1.91 m apart, was 2.4u), and `lanePaint` draws the 1.6u between
    the 6.4u lanes as a flush median (solid yellow edge lines, light hatching) ending 8u short of every
    junction, for the 2D overlay and the 3D decals alike. Avenues split 4.0/4.0. Collectors split
    3.2 (canopy side) / 4.8, because 0.8u further south the north collector's eastbound turn into wash
    bay 3 met canopy C's column or the brushes at every forecourt point tried (best -0.19u, drawn), and
    0.8u further north the south collector's westbound passed the charger back-out tails at 0.2u and
    the end-cap poles at 0.3u. Junction stops are PER APPROACH (`LaneGraph.stopDistance`: 0.6u short
    of the nearest stream crossing the way in — 7.6u on the ingress spur and down the N1 aisle, 6.8u
    from the N1 lane, 6u elsewhere) and the claim distance moves with the stop (stop + 6u); `joinAhead`
    never joins a lane the car stands at the END of. Layout guard: east-avenue stall clearance 3.87 ->
    2.61 ft; the tightest stall/lane (NASH-L2-STALL-01, 1.27 ft) and structure/lane (LIGHT-07, 2.19 ft)
    are unchanged; the seed md5 is unchanged (lanes are not in it). (Read 2026-12-04, after the halls spread
    and the poles moved: stall/lane NASH-STG-E001, 2.61 ft; structure/lane LIGHT-02 against gap lane 0, 2.67 ft.)
  - **Waits that used to be collisions.** RailFlow finds a leader by its CENTRE on the follower's
    path, so a body standing ACROSS a lane was invisible to the lane. A committed staging back-out, and
    the car at its cusp for its first 15u, now stand as stopped bodies on every lane their bodies reach
    (`streamClaims`, same id so `waitsOn` chains still resolve); a back-out waits for any car standing
    in its sweep (`sweepOccupied`) and for traffic within 26u of its claims; a car pulling out waits for
    every stream it CROSSES, not only the lane it joins (`LaneGraph.streamsCrossed`,
    `Rail.merge.cross`); a gate-queue arrival rides the road's line to `INGRESS.x + 8` before turning in
    (`GATE_QUEUE_TURN_X`; queued cars ran converging diagonals into the car in front). A cusp keeps 2u
    (`CUSP_CLEAR`) from every other stall's footprint by giving up to 1.5u of the straight (`cuspGap`):
    temp-block cusps stopped 0.0u from the car opposite. Cost, measured: stopped time +1-2 points
    (fresh0922 @3x 2.7% -> 4.7%: +33 s gate queue, +56 s back-outs and cusps, -15 s at junctions), and
    the 30-car deploy wave drains in ~135 s (was ~120). The flow test's stopped/stuck budgets moved up
    for that reason only; its overlap and on-screen budgets moved down.
  - **Measured worse, do not re-propose:** symmetric 4.0/4.0 collectors (see above) · one global
    junction stop of 7.6u (busy_day stopped 4.8% -> 7.2%; per approach 5.7%) · a junction box sized to
    the 4.8u streams, BOX 12 / RELEASE 12.5 (the founder's first 30 min: overlap 31 vs 20) · treating
    standing and backing cars as leaders by their oriented body in the forward window (busy_day overlap
    79, stuck 61: gridlock) · falling back to a WIDER fillet at wash bay 3 (the look-ahead heading still
    clips the column; the turn point moves instead, `BAY_TURN_SHIFTS`) · stream claims that leave out
    the lane being joined (the waiting car's nose stands in it) · rules on the ROUTE for openings: "at
    least 0.75 of the route it replaces" (refuses openings that hit nothing: p45 523 vs 530 summed over
    seven captures, overlap 58 vs 54) and "never past a 120° turn" (p45 609) · `CUSP_CLEAR` 1u (the
    opening's first turn swings the tail ~0.8u) · a back-out that "asks for a gap" by publishing its
    claims after 6 s (it held the car standing in its own sweep, which held it: 4 cars ~60 s;
    traffic-only asking changed nothing).
  - **Known open:** W-24, the west column's last stall, has no clear back-out when W-23 and S1-2 are
    parked: both swings and every straight down to 6u sweep a car (6.9 s of motion overlap, 2.3 s on
    screen at 3x, in the founder's first 10 min). That is the south-west corner — the seed already trims S1-1 and W-24 0.46 ft where
    their footprints clip — so it needs layout, not motion. S1 cars bound for the egress whose cusp is
    7-16u from the spur turn into it off a short leg (R ~ 3u, 3 p45 events on the founder's run). Two
    S-row neighbours' cusps can face each other (1.6 s), and a car crossing the eastbound stream at
    (88, 173) is not serialised: neither place is a junction. The arrival probe's one N1 "overshoot"
    (45.8u on chase1006, unchanged since base) is the instrument counting a car passing BEHIND the row
    on the one-way rear apron.
- **The two collectors are centred (founder's call, 2026-11-18) — read before touching `NORTH_LANE_Y`,
  `SOUTH_LANE_Y`, stand-ins, junction waits or corner clearance.** Chase: *"The driving lanes between the end of the
  charging stall column and the service and wash bays, and the driving lanes between the ingress/egress side of the
  site and that sides end of the charging stall columns are not centered, and are rather very close to the ends of the
  charging stall columns. That needs to be centered and equidistant."* `NORTH_LANE_Y` 74 → 68.8 and `SOUTH_LANE_Y`
  172 → 176.7: each collector's paint (`sitePlan.COLLECTOR_PAINT`, 6.4u toward the canopies and 8.0u away) stands 4.8u
  from the bays' doors and from the canopies' north end, and 6.3u from the canopies' south end and from the south
  rows' carports (`sitePlan.collectors.test.ts`). Do not move them back toward the canopies. What the move uncovered,
  each fixed and measured on the seven captures:
  - **A car outside the fence enters through the gate.** From the gate queue's spots east of x ~235, Ts became nearer
    than the ingress stub, and `originNode` routed queued arrivals north through the fence and the S3 row into a parked
    car (busyday: 334 stuck samples). Off the lot, a car now starts from the source spur nearest it, if that spur is
    the nearest spur end (`LaneGraph.originNode`).
  - **Stand-ins can deadlock; a stopped car passes one whose car is waiting on it.** A south-row back-out now ends in
    the median and stands in both streams, so two neighbours facing opposite ways each stood in the other's lane, for
    good (live0922: 4,365 stuck samples). Stand-ins carry `RailBody.standIn`; a car stopped `STAND_IN_WAIT_S` passes
    the stand-in of a car whose wait chain comes back to it, latched for its rail (`Rail.passStandIns`), and a junction
    does not wait for such a stand-in past its exit (`stoppedBodyPast`). Each car's `waitsOn` is refreshed as soon as it
    has stepped, so two cars that start waiting on each other in one step see it in that step (a one-step lock cycle
    on fresh0922 otherwise).
  - **A creeping car does not turn** (`SPIN_FLOOR_U`: under 0.001u in a step, the heading holds): 2.5 rad/u let a car
    easing off a stop bar at 0.02 u/s turn faster than its travel, the spin step `turnRadius.replay.test` forbids.
  - **A corner's clearance leaves out the stall the route ends in** (`arcClear`), as an opening already did: the turn off
    the eastbound lane into an S1/S3 stall was refused R 5.8 for 0.1u of its own stall and took R 4.8, a p45 pivot on
    every arrival. With it, p45 fell below the pre-move figures on every ratchet window.
  - **The front pad ends at the collector's paint** (`sitePlan.BAY_PADS`); `FORECOURT_Y` (62, the bay approach line and
    the feeders' duct bank) did not move, so no feeder, cable schedule or CAD length changed.
  - **Costs, stated:** each gap lane is 9.9u longer end to end (a charger is 4.7u further from the south collector,
    and 5.2u further from the north one, where the car leaves); the S rows' drive line now stands 9.8u
    (15.3 ft) from their stall faces, against 14.5u, so south-row cars pull in from and back out into the collector
    itself; the recorded stream's stopped share went 0.8% → 1.04%, most of it one 11 s queue at a fast-charger
    column's mouth (its budget moved 1.0% → 1.1%, the one budget raised). The before/after table for all seven
    captures is in the PR (`claude/depot-simulation-fixes-vi86iy`).
- **Keep Yuka's `SeparationBehavior.weight` low (0.35).** At 2.2 it was *stronger* than
  path-following and shoved cars sideways off the lanes.
- **One car, one size: 9.8 x 4.0u (4.69 x 1.91 m)** — `traffic.CAR_BODY_*` is the traffic model's
  body, the 2D `VehicleDot`, the 3D mesh (`vehicleBody.ts`, shaped in `vehicleEnvelope.ts`) and the
  replay metric's body (`replay.ts`, pinned equal by `RailFlow.gap.test.ts`). It was 10.2 x 4.2
  until the founder asked for "slightly less big/boxy/bulky" (2026-09-28); the glass and roof now
  lean in above the highest charge-port line (`TUMBLEHOME`), so every inlet stays on a vertical
  flank. **The arm's swept quantity is its standoff from the car's FLANK** (`FLANK_STANDOFF_PU`,
  1.866 m): the pedestal offset is derived from it and the car's width, so a narrower car moves the
  pedestal in rather than making the arm reach further than it was measured to.
  ⚠️ Changing `rightOffset` or the car's size moves routed motion and every replay: measure all of
  them (fixture, flow, turn radius, docking, structure clearance, arm clearance), not a drive-by edit.
- **The 3D yard DRAWS each car as its vehicle model (2026-11-13); nothing else reads the model.**
  `fleetModels/assign.ts` names a car's model from the twin's row (`port.profile`, else make and model),
  `fleetModels/yardLod.ts` bakes a light model (at most 12,000 triangles, `yardLod.test.ts`) and
  `three/fleetYard.ts` draws every car of a model instanced (at most 16 draw calls a model, one in the
  shadow pass). The traffic body, every clearance, every robot, the charge-port ring and the 2D plan
  are still the one generic car above, which is also what a car the row does not name is drawn as.
  The models differ from it in size (3.63 to 5.03 m long): do not "fix" that in the renderer. A new
  thing drawn on a car goes in both draw paths (`Vehicle3D.tsx`). `docs/FLEET-MODELS.md`, "In the yard".
- **A stall's wheel stop stands where the farthest-reaching front tyre meets it (2026-12-03).** Chase: *"The front
  tires of all vehicles used to pass through them, instead of stopping against or just before them."* Every stop
  stood 3.4u ahead of the parked car's centre, its depth 3.05 to 3.75u, under every model's front axle.
  `three/wheelStops.ts` places ONE stop a stall from every front tyre the yard draws (`FRONT_TYRES`: the generic car and
  each fleet spec's axle and tyre radius): its near face 4.04u (1.93 m) ahead of the car's centre, where the Lucid
  Gravity's tyre meets the stop's top edge, plus 1 cm (`WHEEL_STOP_TYRE_GAP`). Every other car stops short of it, by
  5 to 24 cm (`wheelStops.test.ts` prints each). **A parked car is never moved to suit its stop:** it stands at its
  stall's pose, from which the charge arm mates at the model's own inlet. A fleet model whose tyre reaches further
  moves every stop, and `wheelStops.test.ts` holds every stop off every solid and every parked car in every charger
  build.
  **One exception since 2026-11-13: the OTTO-CHARGE ARM works to the vehicle's own inlet** (next entry).
- **The OTTO-CHARGE ARM mates each vehicle at its own inlet (2026-11-13).** The twin's snapshot row carries
  `model` and `port` (otto-q-core 0824); `ottoChargeArm/vehiclePort.ts` holds them, `mateSolver.solveMate`
  returns where the base stands on its floor rail (`CR_X`) and cross-slide (`CR_Z`), which of the head's two
  connectors comes forward (`HD_CCS`, `HD_NACS`) and the joint angles, and refuses a car whose inlet is on the
  flank away from the arm. **`mateSequence.ts` is the one order of a mate** (five stops; the arm's pose first,
  then the base), played by `ChargingArm.tsx` and `Robots2D.tsx`: change the order there, never in a view.
  **Every charger stands on its car's LEFT** (`depotPlacement.towardFor` returns -1 for every stall since
  2026-11-13, by Chase's instruction; no fleet vehicle has a right-side inlet). That one function moves the arm, the
  bed, the cabinet, the cleaning arm's sides and the port ring together; otto-q-core 0826 is its engine half.
  A car with no `port` on its row is served the old way, from the stall's middle. The rail bed is a yard solid
  (`dcfc-arm-bed`), and the canopy columns keep clear of it (`structurePlan.canopyColumnYs`). Held by
  `mateSolver.test.ts`, `mateSequence.test.ts`, `armFleetClearance.test.ts` (the CAD arm against each
  vehicle's body), `armColumnClearance.test.ts` and `fleetEnvelope.test.ts`. ⚠️ A new vehicle, a moved inlet
  or a changed `ARM_REACH` needs all five, then `CAD_SPEC_WRITE=1` for the pose file and `cad/clash.py`.
  **The plug and the ring meet the inlet on the model's skin (2026-12-11, *"some of the charging ports are floating off
  cars"*):** `fleetModels/ports.sideInletOnBody` is the one place a side inlet's depth comes from (a Model Y's is 12.5 cm
  inside its widest line); the cross-slide absorbs it, so the joints are unchanged. `depotIntegration.test.ts` holds the
  plug on the ring and the ring on the skin, for every post and model, with and without a twin port.
  The cleaning arm and the wash machine have their own per-vehicle programs (next two entries). `docs/CHARGE-ARM-REACH.md`.
  `scripts/liveChargeShots.mjs --run <id>` films live mates and prints each arm's base position.
- **OTTO-WASH plays each vehicle's own program (2026-11-13).** Chase: *"train all robotics individually for each
  vehicle type ... sensor cleaning at the detail line."* The car's model (`fleetModels/vehicleModel.ts`, the key the
  yard draws it with) goes from the motion driver through `washGate` into the session (`WashSession.model`), and
  `washPoseAt` plays `ottoWash/washProgram.washProgramFor(model)`: the detail arms' places and paths, made BY RULE
  from the vehicle's sensor map and its true-shape solid (`fleetModels/sensorMap.ts`, `washSolid.ts`,
  `ottoWash/fleetWash.ts`), and the shape the air knives follow (`carShape.fleetShape`). A car with no model gets
  the generic program, pinned to the poses before this change. A place the machine cannot do is LEFT OUT with its
  measured shortfall (`FleetDetail.skipped`): never fudge a margin to keep one. Held by `sensorMap.test.ts`,
  `fleetWash.test.ts`, `washProgram.test.ts` and `robotics/washFleetClearance.test.ts` (the CAD against each
  vehicle). ⚠️ A new vehicle, a moved sensor, a changed `washSpec`/`DETAIL_SPEC` or a changed rule needs all four.
  `docs/WASH-PER-VEHICLE.md`.
- **The OTTO-CLEAN ARM plays one program a vehicle (2026-11-13).** Chase: *"train all robotics individually for
  each vehicle type ... Our system knows which car is pulling into which stall."* A `CleanProgram`
  (`ottoCleanArm/cleanArmPose.ts`) is a list of VISITS, one a door opening, each with its strokes, its aperture
  plane, its swing-in height and its ready point; the phase chain is built from it (eight moves a visit,
  `cleanArmSpec.cleanChainFor`), so a four-door car has four visits (`clean_a` .. `clean_d`). The generic car's is
  `GENERIC_PROGRAM`, pinned to the old joints to the last bit (`cleanProgramGeneric.test.ts`). Each fleet vehicle's
  is MADE BY RULE from its cabin (`fleetModels/cabin.ts` derives openings, door leaves, seats, floor and headliner
  from the spec; `cleanProgramFleet.ts` searches each stroke's wand and keeps only what holds every margin) and
  STORED in `ottoCleanArm/programs/fleetPrograms.json`. The gate passes the row's model key
  (`cleanGate` `model`, `TwinMotionDriver.fleetModelOf`), the session keeps it (`CleanSession.program`), and every
  view draws `cleanSessionJoints(session)`: never pick a program in a view. ⚠️ A changed vehicle spec, `CLEAN_ARM`,
  or generator rule makes `cleanProgramFleet.test.ts` fail until
  `CLEAN_PROGRAM_WRITE=1 npx vitest run src/lib/ottoCleanArm/cleanProgramFleet.test.ts` rewrites the file; then
  `cleanArmFleet.test.ts` must hold (every pose of every vehicle's cycle against its own body, leaves, openings,
  cabin, seats, and the charge arm at its own mate). `docs/CLEAN-ARM-PER-VEHICLE.md`.
- **OTTO-TIRE changes wheels in each service bay (2026-11-17).** Chase: *"robotic arms for service bays ... places old
  tires on one rack, grabs new tires from separate rack ... a tool/head that accounts for screws/nuts ... camera input
  ... The lift can be automated ... include electrical design for the machine and into the yard itself."* An in-ground
  lift, a portal on 2 floor rails and 2 wheel robots whose heads keep each nut in its own socket
  (`src/lib/ottoTire`, `cad/otto_cad/robots/tire_bay.py`, `docs/OTTO-TIRE.md`). The program is made BY RULE for each
  fleet car (`tireProgram.tireCycle`) from its facts and its `WHEEL_FACTS` (pattern, fastener, hex, torque, cover, each
  with its source): a model with no `WHEEL_FACTS` entry throws. `TIRE_BAY` lives in `tireBayFit.ts`, not in
  `tireSpec.ts`, because `structurePlan.tireBaySolids` reads `tireSpec` (an import each way is a cycle): keep
  `tireSpec.ts` free of site imports. The bay's feed from TX-AUX and the machine's feeders are `siteService.ts`
  (`SERVICE_ONE_LINE`), and the CAD's cable schedule must name the same ratings (`cadCables.test.ts`). The build checks
  every conduit's fill (NEC Chapter 9, Table 1) and raises on an overfilled one. OTTO-Q has no wheel service yet, so the
  yard draws each machine at home and the cockpits carry its facts but show no live state.
- **OTTO-TIRE is now 2 arms and 2 wheel walls, key `tire_cell` (2026-12-04).** Chase found the first machine could not
  return a used wheel to a rack or take one from stock, and asked for arms. The paragraph above describes the first
  machine; what it says about `WHEEL_FACTS`, the import cycle, the feed and the conduit fill still holds.
  `docs/OTTO-TIRE-V2-DESIGN.md` (section 12 is what is built). Numbers `src/lib/ottoTire/tireCellSpec.ts`, kinematics
  `tireArm.ts`, program `tireCellProgram.ts`, live session `tireSession.ts`, CAD `cad/otto_cad/robots/tire_cell.py`, 2D
  `src/components/canvas/TireCell2D.tsx`, plan solids `structurePlan.tireBaySolids` from `tireCellSpec.PLAN`.
  `tireProgram.ts`, `tireSpec.ts` and `cad/otto_cad/robots/tire_bay.py` stay as libraries the new machine reads (wheel
  facts, lift, head parts): do not delete them, and `tire_bay` is in no build list. `cadYard.test.ts` measures the arm
  against each fleet car at each wheel; a changed head, finger or arm must keep it. ⚠️ A changed `tireCellSpec`, a new
  fleet car or new wheel facts needs `CAD_SPEC_WRITE=1` for `cadSpec` and `cadPoses`, then `cad/build.py tire_cell`,
  `cad/clash.py tire_cell --baseline` and `cad/line_ends.py tire_cell`, then `ROBOT_FACTS_WRITE=1` for the facts file
  and its copy to both cockpits. ⚠️ Two keys are kept for the cockpits: the facts file's entry is still `tire_bay`
  (`machineFacts.FACTS_KEY`), and a link with `robot=tire_bay` opens `tire_cell` (`cockpitLinks.LINK_ROBOT_ALIAS`).
  **Wheels are drawn (2026-12-04, design doc 12.6).** Each program step carries a `WheelBook`; `tireWheels.wheelPlaces`
  gives each wheel's place; `tireWheels.test.ts` proves no wheel jumps, is lost or is doubled at a change of the book,
  so a new step that moves a wheel must change the book at the instant the head's grip changes. A yard car's wheel is
  its own baked part (`yardLod` `wheel`/`wheels`), drawn 4 times a car, so a car on the lift can show a bare axle.
  The program works where the yard's car stands (body centre on the lift mark, `tireVehicle`). ⚠️ The wall's stock in
  the yard is a stand-in: OTTO-Q has no record of a wall's contents.
- **A car's doors are per flank, and on the charger's flank per OPENING (2026-11-13, per opening 2026-11-14).**
  Every charger stands on the car's left (the cleaning arm's PORT flank), and an open left door leaf is where the
  charge arm stands or passes. Chase: charge and clean together where the design allows, one after the other only
  where clearance forbids it. So the far flank's doors open first and shut as the arm leaves that flank. A
  port-flank opening's doors open only while the charge arm is STILL in a state measured clear of THOSE doors for
  that vehicle (`CleanVisit.beside`, from `chargeArmBeside.measureOpeningBeside` over the doors' whole travel,
  stored with the visit; `CleanProgram.beside` is the whole flank's and gives the charge arm's PARK position,
  `beside.parkX`, `mateSequence.stepMateSeq` stop 0, `TwinMotionDriver.chargeParkSlideAt`). Only the doors of the
  opening the arm is at are open (`CleanSession.doorPortBy`, in the program's `flankDoors` order, drawn per door
  through `doorStore` `leftEach` / `rightEach`). A program puts first the port visits that may be worked with the
  connector in: the I-PACE's rear door (its front door's leaf is at the inlet), and on the Ojai and the Zoox a
  visit with ONLY the front sliding panel open (`CleanVisit.partial`, strokes made in `cabinProfile(spec, doors)`;
  the rear panel lies over the assumed inlet). At an opening that may not open yet the arm WAITS parked up
  (`CleanSession.waiting`), and if the twin's step ends first the home session says the port flank was not finished
  (`portNotDoneFor`, `portPartDone`). The charge arm starts no mate and no release with a port door not shut
  (`cleanGate.factsForChargeArm` -> `armSessionInput`; `holdsConnector` keeps the connector in while a waiting
  arm's door is still closing; a faulted charger's connector waits for the doors too). `armGate` plays its own
  `MateSeq` to know when the machine is still (`armState`). The compositions are `cleanGate.chargeArmFacts`,
  `portRule` and `factsForChargeArm`: use them, never re-derive in a view. Held frame by frame by
  `engine/motion/cleanInterlock.test.ts`. ⚠️ Do not reorder a program's port visits by hand: the I-PACE's straight
  swing across the roof to its rear door measured 0.011 m from the charge arm on its rail, so that swing goes by
  the front door's ready point (`CleanVisit.swingVia`, 0.230 m). ⚠️ An Ojai, I-PACE or Zoox on charge still has ONE
  port visit that waits for the connector to come out (137 s to 147 s after the charge in the measured case, 44 s
  to 45 s of it fixed); the engine still holds these cars for up to a whole cycle after the charge.
  `docs/CLEAN-ARM-PER-VEHICLE.md`.
- **`ResponsiveGuard` routes phones to the PHONE cockpit** (`src/components/phone`, since 2026-09-30):
  a touch-first screen whose short side is < 600 px, or any window < 900 px (`phoneLayout.isPhoneViewport`;
  `?phone=1` forces it). Everything else gets the desktop cockpit, unchanged — test the desktop at
  1440×900 or larger (the side panel auto-collapses below 1200 px). The phone cockpit REUSES the
  desktop's tab components and run calls (`useTwinControl`, `blackbox.stopAndReset`): do not fork a
  panel for the phone, and do not change a shared panel for phone-only reasons without checking the
  desktop. Its Start/Pause/Stop are the real controls for everyone watching the run.
  **Top edge: `var(--phone-top)`, not `env(safe-area-inset-top)` (2026-12-11).** In a home-screen web app, iOS blurs
  the page under the status bar, and the blur fades out about 30 pt lower. Chase saw the run bar's top row draw soft.
  `--phone-top` (`src/index.css`) is the inset plus as much again, up to 32 px, and 0 with no status bar. Put any
  phone content that sits at the top of the screen below it: the run bar, the full-screen sheet and the toaster use
  it.
- **The city around the depot is scenery, not world** (2026-10-04, `cityPlan.ts` → `cityMesh.ts` →
  `UrbanSurround.tsx`): streets, ~1,900 buildings, a downtown skyline to the north with one
  two-spired tower, a river with bridges, street trees, lamps and signals, built once from a seed
  into ~33 draw calls that cast and receive no shadows. Nothing reads it and nothing in it moves
  but the night lights. `cityPlan.test.ts` pins what it must never do: stand on the depot block,
  the south road the fleet drives, the lawn across from the gates (the old Entrance camera's; Aerial looks over it), or in any preset's or
  live-view camera's way. Add a camera, and the test checks it. DepotGround draws only the depot's
  own block and its stretch of the road; the camera's far plane is `CITY_VIEW_FAR`, and the sky and
  haze now dim with the sun (`DayNightLighting`), so the city's lit windows read at night.
- **One render quality: High, on every device (founder's call, 2026-10-12):** *"Remove all other
  video quality options in the digital twin other than 'high'. I don't want auto, or low, or medium.
  Always just 'high'."* The depot view draws MSAA, soft 2048² sun shadows, the whole post stack
  (N8AO, bloom, vignette, SMAA), clear-coated paint and full weather at min(devicePixelRatio, 1.5);
  the OTTO-Q stack draws MSAA and bloom at up to 1.75x. There is no quality picker (desktop or phone),
  no Auto mode, no `?quality=` override, and a slow frame never lowers the picture. The Medium / Low
  tiers, the frame-rate governor and the baked ground AO that stood in for N8AO below High are
  deleted. Do not re-add tiers or a picker.
  **The tone curve lives in the composer (2026-12-11).** `EffectComposer` turns the renderer's own tone mapping off
  while it draws, so the Canvas `toneMapping` never tones the depot view. Until 2026-12-11 nothing did: every lit
  surface over 1.0 clipped flat (Chase: *"too blob-y and cheap/basic video game"*). The ACES `ToneMapping` pass in
  `DepotPostProcessing` is the one curve now. It reads the Canvas `toneMappingExposure` (`TONE_EXPOSURE`). Set the
  exposure through that prop: R3F re-applies the Canvas `gl` props when the Canvas re-renders, so a value set on `gl`
  elsewhere is lost. The daylight is trimmed for the curve (`dayNight.lightShape`). Tune light and exposure together,
  and check day and night frames, white robots and cars in the sun first.
- **The wash bays are robotic rollover machines (founder's call, 2026-10-20):** *"Car pulls in and the machine
  moves back and forth over it several times to wash and rinse and blow dry before vehicle leave."* One portal
  gantry per bay on two floor rails (`src/lib/ottoWash`, `docs/OTTO-WASH.md`), six passes over the parked car
  (pre-soak, two brush passes, rinse, two air-dry passes), and on a detail seat two vacuum wands through the open
  doors first. The twin owns the seat (otto-q-core 0746 times it, 0762 publishes `bay_seat {since, ends_at}`); the
  machine plays inside it and holds the car until it is home (`engine/motion/washGate.ts`, one evaluation like the
  arms'). A moving car only ever meets the machine AT HOME, so `structurePlan` carries it there, retracted, plus its
  rails; `washPose.test.ts` measures every moving part against the car's solid, its open doors and its seats. The 2D
  plan draws the same machines from the same session (`WashGantry2D.tsx`). The gate plays a slow frame in 0.25 s steps
  (`WASH_SUBSTEP_S`): played as one capped step, a frame a second at 3x lost a third of its time and the twin's seat
  cut a detail program off in its vacuum (`washGate.test.ts`).
- **Every robot keeps the twin's clock at any frame rate (2026-10-21).** The wash machine, the OTTO-CLEAN ARM and the
  OTTO-CHARGE ARM each play a frame's sim time in 0.25 s steps (`WASH_SUBSTEP_S`, `CLEAN_SUBSTEP_S`, `ARM_SUBSTEP_S`).
  Their reducers take at most 2 s and one transition a call and drop the rest: right for a frame at 60 fps (0.05
  sim-s at 3x), short on a slow one (a phone, a headless browser, a background tab, 8x). Measured on the old
  stepping: at 3 sim-s a frame the cleaning arm got 96 s of side B's 149 (none at 8) and the charge arm latched at 33
  s against 18.5; at 12 the depart gate's 60 s cap, which counts the sim clock, released the car with the arm still
  folding, and at 20 with the connector still coming out. The charge arm's two evaluations, `ChargingArm.tsx` (drawn)
  and `armGate.ts` (the hold), both call `roboticService.playArmSession`, and neither plays a clock jump of more than
  30 sim-s (`armElapsedS`), so they keep the clock and each other however their frames fall (`armGate.test.ts`,
  `cleanGate.test.ts`).
- **The 2D plan draws every stall where its car stands (2026-10-21).** A bay's or a staging stall's position is the
  parked car's centre, and both are drawn centred on it; a staging stall is the outline the 3D view paints
  (`sitePlan.STAGING_STALL_PAINT`), laid along the car. They used to be drawn from that point as a corner, so every
  parked car sat on its stall's corner and the side columns' stalls stood across their cars (`StallBay.test.tsx`).
- **The 2D plan draws every robot and every open door (2026-10-21).** The app opens on the plan
  (`simulationStore.viewMode` '2d'), which drew the wash machines and nothing else of the robotic depot. `Robots2D.tsx`
  draws each fast charger's OTTO-CHARGE ARM and OTTO-CLEAN ARM and each car's open doors from the sessions the 3D view
  draws (`TwinMotionDriver.armSessionAt`, `cleanSessionAt`, `doorStore`), through the 3D geometry seen from above
  (`lib/planRobots/robotPlan.ts`, held equal to the 3D rigs by `robotPlan.test.ts`). It decides nothing. A robot added
  to the 3D view is added to the plan the same way, or the plan misstates the depot again. A faulted charger's FAULT
  mark is its own layer over them (`Stall.StallFaultMarks`): drawn with the stall, a folded arm crossed the word.
- **The idle twin draws the depot the twin has (2026-11-02).** With no run, the scene bridge reads the twin depot's
  layout and draws its charger build (`useTwinSceneBridge` -> `TwinMotionDriver.adoptChargerBuild`), as it does for a
  run, and asks again if the read fails. It used to read the build only with a run, so from otto-q-core 0763
  (2026-10-22 CT) the idle cockpit and the live view drew canopies B and C as 30 standard chargers with no charge arm and no
  cleaning arm (Chase: *"I don't see the overhead robovacuums or robotic charge arms in the other 2 stall sections"*).
  `as_built` is only what is drawn before the first layout read lands. A build-dependent thing that reads the build
  any other way than through the layout misstates the depot the same way. Tests play the layout as the twin served it
  (`__fixtures__/twinLayout.served1102.json`); `scripts/idleDepotShots.mjs` shoots both pages with no run.
- **The old Intelligence, Orchestration and Events tabs are removed (2026-11-10).** Chase called them *"a lot of
  redundancy and slop data"* on 2026-09-29, the OTTO-Q and Agent tabs replaced them the next day, and their sources
  sat in the tree unmounted for six weeks, where one still drew a model's id from data. Do not bring them back: what they showed that was
  kept is on those two tabs (`docs/OTTO-Q-FUNNEL-AND-AGENT-TABS.md`; the last commit that holds the old sources is
  `cdaaf24`). Two things that look dead and are not: **nothing in the twin imports `src/lib/eventFeed.ts`**, and the
  cockpits carry it byte for byte, so it and its test stay; and `src/lib/intelligenceStack.ts` is types only, because
  the hook and both tabs read the stack through them. To find code the app cannot reach, walk the imports from the
  six entry points (`index.html`, `view.html`, `day.html`, the three `*-check.html` pages), not a search for the file's
  name: a name in a comment reads as a use.
- **The recorded day is a recording, not live (2026-12-30, `docs/RECORDED-DAY.md`).** `day.html` plays one lab day with
  several hundred cars through the twin's own scene and motion driver. Its banner stands above everything and is never
  dropped, it asks the live twin for nothing (`useTwinSceneBridge(layoutOf)` takes the recording's own layout), and it
  says so when the yard draws fewer cars than the depot holds. Its charts (`src/day/DayCharts.tsx`) stop at the
  recorded clock and read only the file: a chart whose data the file does not carry is not drawn. The Capacity and Runs
  tabs link to it (`src/day/RecordedDays.tsx`): links only, with the flask, and no finding. It turns on one driver rule
  that the live twin does not use (`waitForOwnStall`: each car in the stall the twin gave it). A file in `public/days` is a
  finished run from committed lab files with its score.
- **The Research tab is research, not live (2026-11-03).** Chase asked for the research lab's results *"into a
  'Research' tab in the twin"*. `TwinResearchTab` reads one thing, otto-q-core 0793's `ottoq_research_feed`
  (`twin.researchFeed`, anon, read-only), when it opens and every minute while open. Nothing in the engine reads those
  findings and nothing in the tab reads the run. Its banner stands above the list at every scroll position and a flask
  marks the tab: never draw a finding in a live panel, and never drop the banner. Titles, summaries, metrics and
  evidence are text the app does not write, so they go through `publicText()`; every time is CT (`research.ctTime`).
  It is the tenth tab (key `0`), so at the panel's 420 px the tab bar wraps to a third row. Tests play the feed as it
  was served (`__fixtures__/researchFeed.served1103.json`).
- **The Background tab says each number once, and its ledger is one card a provider, one line a role (2026-12-30).**
  "Live facts" at its foot repeated six counts that stand higher on the tab, so it went, on the product owner's call.
  Put a new number in the section that explains it, never in a second list. The foot of the tab keeps the sources that
  did not answer, and the time of the last read. **`ottoq_intelligence_ledger` groups by provider AND role, so never key
  or name a row by its provider alone** (`background.providerCards`). The battery planner has two rows: `planner`
  proposes charge plans, and `hindsight` grades a finished day (otto-q-core 0804, 0805). A grade proposes nothing by
  design, so that line counts days graded, never "0 proposals". Tests play the ledger as it was served
  (`__fixtures__/ledger.2026-12-30.json`).
- **The Robotics tab is the robots' engineering CAD, design data, not live (2026-11-07).** Chase asked for a tab that
  breaks every robot down *"to each screw or washer"*. `cad/` (Python, CadQuery) builds the charge arm, the clean arm
  and the wash machine as STEP + GLB + bill of materials into `public/cad/`; `TwinRoboticsTab` draws them
  (`docs/OTTO-ROBOTICS-CAD.md`). **The CAD has no numbers of its own:** it reads `cad/spec/robots.json`, which
  `src/lib/robotics/cadSpec.ts` writes from the twin's robot specs. Change `cobotSpec`, `cleanArmSpec`, `washSpec`,
  `cabinetEnvelope` or the car and `cadSpec.test.ts` fails until you run `CAD_SPEC_WRITE=1 npx vitest run
  src/lib/robotics/cadSpec.test.ts` and `cad/.venv/bin/python cad/build.py`; `cad.test.ts` then checks the rebuilt GLBs
  against the specs. Poses in the tab come from the twin's own IK and choreography, never from angles typed in the tab.
  **The one time the tab reads the run is "Follow a robot in the depot" (2026-11-11):** the model takes the pose of a
  machine the yard draws now, from the motion driver's own session (`armSessionAt`, `cleanSessionAt`,
  `washSessionAt`) through the yard's own pose code (`src/lib/robotics/liveFollow.ts`,
  `src/components/robotics/useLiveFollow.ts`). It reads and decides nothing, and the banner names the machine it
  follows. Do not give the follow a session, a pose or a clock of its own.
  **A step of the cycle can be picked (2026-11-11):** in "How it runs", or by a cockpit's link `?step=<id>`
  (`cockpitLinks.stepFromSearch`); the model takes the pose that step ends in, from `cycleScript`. PULSE links here
  from its status feed. PULSE draws no model and has no live follow, on Chase's call.
  **Every CAD change ends with the clash check:** `cad/build.py`, then `cad/clash.py --baseline` with the same code,
  then `cad/line_ends.py` (every rigid line's both ends held: `public/cad/<robot>.ends.json`, held by `cadEnds.test.ts`;
  the contact test alone passes a cable held at one end with its other end in the air).
  It places every part at the stowed pose and at every twin pose in `cad/spec/poses.json` (written by `cadPoses.ts`;
  rewrite it with `CAD_SPEC_WRITE=1 npx vitest run src/lib/robotics/cadPoses.test.ts` when a pose or a joint name
  changes) and writes `public/cad/<robot>.clash.json` with the GLB digest it checked. `cad.test.ts` fails on a stale
  report or on more clashes or loose parts than `cad/clash_baseline.json`, which only goes down, and holds all three
  robots at zero. A clash left in the baseline is a named design finding in
  `docs/OTTO-ROBOTICS-CAD.md`, not noise. The check clamps each joint to its limits, so a twin move past a limit is
  invisible to it: `cad.test.ts` checks every pose and cycle frame against every joint's limits for that reason.
  Bought assemblies drawn as envelopes carry a class mass, marked as such: never quote a CAD mass as measured.
  The tab reads no run. Its 3D view decides nothing. It has no number key (Research keeps 0).
- **The yard's robots are that CAD (2026-11-07).** Chase: *"implement these designs into the actual simulation and in
  the yard so that these are the actual machines"*. The depot draws every charge arm, clean arm and wash machine from
  `public/cad/<robot>.depot.glb` (`cadFleet.ts` loads it once, `robotics/cadDepot.ts` cuts it into instanced parts,
  `instancedFleet.ts` draws every robot of a kind in one set of draws), posed from the same sessions as before: the
  charge arm's IK angles, `catalog.cleanAngles`, `catalog.washJoints`. Until it loads, or if it cannot, the procedural
  robots draw. **A CAD change must pass `src/lib/robotics/cadYard.test.ts`** as well as the clash check: the CAD as
  the yard draws it against the car, the doors, the cabin, the cabinet, the riser, the beacon, the other arm and the
  wash hall's walls, with the procedural robots' margins (design findings 8 and 9 were found this way). The clean arm's
  cabin vision pod (subsystem `VISION`, `cleanArmSpec.visionPod`) rides the wand and is held to the wand's 0.03 m, not the
  0.10 m: the wrist has no room for it (finding 26). `cleanArmFleet.test.ts` holds it to each vehicle, because the program
  generator's capsules do not carry it. The clean
  arm's header beam and drop column stay with `SolarCanopy` (`CLEAN_CANOPY_STEEL`); `ChargingField` and `WashBays`
  drop their simple riser, trunk and rails once the CAD has loaded, because the CAD draws its own: never draw them
  twice. A robot's working point in the CAD must stay where the twin's is (`cadDepot.test.ts`).
- **Up close the yard draws the full CAD, and no line or part may stand off what holds it (2026-11-15).** Chase:
  *"There cannot be gaps between cables randomly plugging into charging system or just floating off of robotic arms
  with gaps ... I need super high-level 4K detail when it comes to some of these integrations."* The robots nearest the
  camera draw from `public/cad/<robot>.near.glb` (every visible part; `robotics/cadDetail.ts` picks them by distance and
  view, never by frame rate), the rest from the depot model. **A CAD change must pass `src/lib/robotics/cadDetail.test.ts`:**
  no floating part (1 mm on the full and detail models, 10 mm on the depot model), every line's end seated in what
  holds it at every twin pose, every chain's lines inside its links at their constant length, and no left-out part
  visible. Mark a part sealed inside an actuator `sealed=True` and a part under the deck, in a pad or closed inside a
  casting (the charge arm's copper) `yard_hidden=True`; never leave one out by name alone. The charge arm's castings are
  the wash arms' too (`build_chain`): a port cut in one is in both, so close it on the machine that does not use it. A boot that ends in a fitting's collar takes `lead_a`/`lead_b` (straight that far):
  a loop solved bending from its very end cuts its collar (design finding 20).
- **Every line is in the cable schedule (2026-11-15).** Chase: *"I know the exact pieces and length of certain cables and
  exact routing of electrical wire."* Each robot's builder declares its cables, hoses and tubes once, end to end
  (`m.cable(...).run(...)`, `cad/otto_cad/cables.py`); the build writes them into the parts list (`cables`) and as
  `public/cad/<robot>.cables.csv`, and stops on a piece in a part the model lacks or a bend tighter than its line
  allows. **A new line, conduit or duct gets its line in the schedule in the same change** (`cadCables.test.ts` holds
  that every line a chain carries is listed and every drawn piece names its line). Never quote a line's length from
  its parts-list piece: a DC core's drawn piece, from its output block in the cabinet to the chain, is about a third of it.
- **Each fast-charger post is an all-in-one 350 kW charger (Chase, 2026-11-15: "All-in-one posts";
  `cad/otto_cad/robots/charge_cabinet.py`).** It takes 480 V AC straight from its charger transformer and holds the power
  modules, the DC switching, the connector's cooling and the arm's controls, at the outline of a bought all-in-one charger
  (`cabinetEnvelope.DCFC_CABINET_PU`, 1,210 x 2,215 x 764 mm). It was drawn as a split charger's post first, and the split
  charger's power cabinets had nowhere to stand: the maker allows 60 m of cable from a power cabinet to its post, and no
  free ground lies that close. Its face toward the arm did not move when it grew (`CABINET_BACKSET_PU`), so the arm's
  working space is the same. **Each post's feed is measured on the site plan** (`src/lib/siteFeeders.ts`: one duct bank,
  from the transformer yard round the office to each canopy's spine), written into `cad/spec/robots.json` and quoted on
  the schedule's lines: change the site plan, a transformer or a post and `siteFeeders.test.ts` and `cadSpec.test.ts` say
  so. Its parts are `yard_hidden`: `ChargingField` draws the yard's cabinet box from the same numbers. **A reference part
  hides every overlap with it:** while the cabinet was a reference envelope, the J2 boot hung 180 mm into it at stow and
  the clash check called that context. A solid a moving part can reach is a real part, and `cadFlex.test.ts` holds the
  flex links off the cabinet. **No air reaches the charge arm (Chase, 2026-11-16):** its head's plunge actuators and float
  lock are electric, powered through the tool cable. The depot's one compressed-air plant stands in the ops building's
  office block (`sitePlan.AIR_PLANT`), and its mains to the 3 canopies and the wash hall are measured in
  `src/lib/siteAir.ts`: the clean arms' air knives are the only tool at the depot that uses air. **Each fast-charger
  canopy's plant** (its board, fed from TX-AUX, and its vacuum producer) stands under the canopy's south end
  (`sitePlan.CANOPY_PLANT`, in the structure set), and every clean arm's supply and network run from it is measured in
  `src/lib/siteCanopy.ts` and written into `cad/spec/robots.json` (`site.cleanArmRuns`): no robot's cable schedule has an
  open line, and `cadCables.test.ts` keeps it so. `docs/OTTO-ROBOTICS-CAD.md`, findings 22 to 25.
- **The two cockpits read the robots from here (2026-11-09).** Chase: *"Pulse should have depot/operator level info on
  the functionality of the machines ... Orchestra needs just user/asset/vehicle owner detail from a stall or stage
  perspective. ... I think just the twin needs the CAD level detail."* What a machine IS has one home:
  `src/lib/robotics/machineFacts.ts` builds `public/cad/robot-facts.json` from this tab's own sources, and
  `machineFacts.test.ts` fails when the file is stale (`ROBOT_FACTS_WRITE=1 npx vitest run
  src/lib/robotics/machineFacts.test.ts` writes it). **OTTO-PULSE and OrchestrAV carry a byte copy at
  `src/lib/twin/robotFacts.json`: when the file changes, copy it to both**, with the wire types
  (`src/lib/ottoTwin.ts` to their `src/lib/twin/types.ts`) if those moved. What a machine is DOING they read from the
  snapshot and the depot cards, never from that file. A cockpit opens this tab on one machine with
  `/?tab=robotics&robot=<charge_arm|clean_arm|wash_gantry|tire_cell>` (`cockpitLinks.ts`): keep those keys, and `tire_bay`, which opens `tire_cell`. The tab's
  banner links back to PULSE's Robots tab (`pulseRobotsUrl`, `/?tab=robots`).
  `docs/OTTO-ROBOTICS-CAD.md`, "What the two cockpits show".
- **From above, the roofs fade (2026-10-20):** the solar modules and roof membranes go to 16% when the camera looks
  down more than 40 degrees (`RoofXray.tsx`, back below 32), because from the Bird Eye view they hid every robot
  the depot has. The station presets (**Charge Arm**, **Clean Arm**, **Wash**, **Service**) frame them close. A view
  choice only; do not make it a world fact.
- **The 3D camera: 3 overviews, station shots, and the Tour (founder's call, 2026-12-10):** *"there should be 1-3
  overhead/hero shots and then all other angles need to be specific shots of service stations and vehicles and stalls
  ... one angle that ... pans between all camera stations with activities and services mid-operation, and toggles every
  1.5-2 seconds"* (for screen recording). Overviews: Bird Eye, Aerial, Hero. Every other preset is a station
  (`cameraPresets.STATION_PRESETS`): it frames a stall of that kind in use now (`stationActivity.ts` reads the roster,
  the stalls and the live poses), a second click the next one, else the station's fixed view. A shot is a recipe in
  the stall's or car's own frame (`stationShots.ts`), so it follows the layout the twin serves (L2 Charger only shows
  when the build has L2 stalls). **Tour** (`tourPlanner.ts`, played by `CameraTour.tsx`): a hard cut every 1.9-2.4 s of
  wall clock (2026-12-11: *"make each clip very slightly longer"*), each shot a slow drift, only the stations at work, an overview every 6+ station shots; a preset, Stop
  Tour or a tap on a car ends it. `stationShots.test.ts` holds every shot, on every stall of all three builds, above
  the ground, out of the machines, on one side of every hall wall, off the cabinets and light poles, and clear of
  RoofXray's 32-40 degree band; add a shot and it is checked. Dev hooks: `window.__stationShot(kind, angle, i, t)`, `window.__activeStations()`.
- **The charging halls (2026-11-30, `docs/CHARGE-HALL.md`):** each canopy has 4 walls and a door for each charger
  stall (`structurePlan.hallRect`, `hallDoors`, `hallWallSolids`; drawn by `ChargeHall.tsx` and the 2D plan). The
  walls stand OUTSIDE the roof edge (1.20 m at the sides, 0.96 m at the ends): an arm's rail bed and a charger cabinet
  reach past the roof edge, and a wall on the edge stood in them. `structurePlan.hall.test.ts` holds the walls off
  every car, charger, bed, column and plant; `TwinMotionDriver.dcfc30.test.ts` measures the least a moving car keeps
  from a wall (0.54 m). Move a stall, a bed or a lane and both must still pass. The twin says whether the doors work
  or stand open (otto-q-core 0850, the snapshot's `hall_doors`; absent reads as open). `hallDoorGate.ts` says which
  door a car needs open and `HallDoorCurtains` draws it. No door holds a car. `HallXray` fades the halls' walls, roof strips
  and curtains for every camera but a far, level one (they use their own materials, `hallPanel` and `hallCurtain`,
  so no other building fades). `scripts/hallDoorShots.mjs` plays a recorded run with the doors working, or a live run
  with `--run`. **The guard is measured, not drawn (`src/lib/canopyGuard.ts`):** every car's charger side and far side
  must be seen by a safety scanner, through every cabinet, column, wall and parked car (`canopyGuard.test.ts`). Its
  first run found that no riser scanner sees a car's far side, so the 24 cabinet-back scanners exist. Move a stall, a
  cabinet or a scanner and that test must still pass.
- **The halls stand twice as far apart (2026-12-03, `docs/CHARGE-HALL.md` section 8):** Chase: "the charging columns
  are too close together". Canopy A's roof is at x 52.5..82.5 and B's at 117.5..147.5 (were 88..118 and 135..165); C
  did not move. Hall wall to hall wall is 30.0u (14.4 m) A-B and 29.5u (14.1 m) B-C, was 12.0u (5.7 m) in both gaps.
  `sitePlan.GAP_LANES` is derived from `CANOPIES`: each inner lane on the middle of its gap, the two outer lanes 8u
  outside the outer roofs. The lane between A and B is on the exit's line, so it starts at the exit's own junction,
  `S_eg` (there is no `Sg1`), and `lanePaint` reads `S_eg>Ng1` as a gap lane so it keeps its stop bar. **The gap lanes
  are driven and painted on their own line** (`LaneGraph.setDriveOffset(…, 0)`): a charger car turns in from that line
  and backs out onto it (`chargerTurnIn`, `chargerBackOut`), and until 2026-12-03 the paint stood 3.2u east of the
  cars, into hall A's west wall. **A car leaves a charging lane only at its north end, and only straight on**
  (`LaneGraph.setExitAtEndOnly`, read by `routeOff`): on its own line the west lane came within `OFF_REACH` of the west
  column's turn-ins, and 31 routes on live0922 turned left off it mid-block, across the strip, the west avenue and two
  light poles (main: 0). `parkDirect.replay.test.ts` holds every staging route to it. The light poles' footings were
  not in the structure set then; they are since 2026-12-04 (the light-pole entry below). The
  `Canopy` and `Robots` presets (now DCFC Hall and the station shots) and the shot scripts' canopy x values moved with the halls. `TwinMotionDriver.dcfc30.test.ts` plays the layout the twin serves after otto-q-core 0853 moved the canopy A/B
  stalls (`__fixtures__/twinLayout.served1203.json`). Move a canopy and `sitePlan.canopies.test.ts`,
  `lanePaint.test.ts` and the hall tests above must still pass, and the layout seed is regenerated
  (`npm run layout:seed`, then `node scripts/checkLayoutGeometry.mjs`).
- **Every light pole's footing is a solid (2026-12-04, `docs/CHARGE-HALL.md` section 9).** Chase: *"Go ahead and fix
  the light pole footings too."* Each pole stands on a round footing `sitePlan.LIGHT_POLE_FOOTING_R` (0.7u) in radius;
  `structurePlan.lightPoleSolids` puts all 11 in the structure set, so the clearance replay, the motion audit and
  corner widening see them, and the seed writes each footing as its pole's footprint, centred on the pole. Before,
  no test saw a pole: replayed cars drove through 3 footings (LIGHT-01 to 03 at x 38, by up to 0.30 m, each the tail of
  a W stall's back-out at its cusp, not a car turning in as an earlier note said), and the 3 canopy end caps stood in
  their halls' south walls. The west poles are at x 40 and the end caps at y 167.5: replayed, a car body keeps at
  least 1.42u (0.68 m, LIGHT-08) from any footing, and the largest fleet model, at the same poses, 1.13u (0.54 m,
  LIGHT-02). The motion audit's event file was byte for byte the same before and after. `structurePlan.test.ts` holds
  each footing 1u off a car on any lane's drive line and out of every other solid; `sitePlan.canopies.test.ts` holds
  the end caps outside their halls and off the south collector's paint. Move a pole, a lane or a hall and both must
  still pass. otto-q-core 0854 moved the database's poles (LIGHT-03 to 06 had stood in lanes there since 2026-08-06).
- **The arrival inspection arch (2026-12-01, `sitePlan.ARRIVAL_ARCH`, `docs/ROBOT-VISION.md` section 3):** a drive-through
  camera arch over the inbound lane inside the gate, where every recorded car drives straight. Its 2 legs and its
  pedestal are in the structure set (`arrivalArchSolids`); `arrivalArch.replay.test.ts` holds moving cars 0.5 m off them
  and the cars through it straight. Drawn by `ArrivalArch.tsx` and the 2D plan. Move the gate, the inbound lane or the S-row stalls beside it
  and that test must still pass. In the engine it does the perimeter walkaround (otto-q-core 0851, `arrival_arch`).
  Its cameras and road units are ONE layout (`sitePlan.ARRIVAL_ARCH_UNITS`) that the 3D draws and
  `arrivalArchCoverage.test.ts` holds against all 6 fleet vehicles: move a camera or a plate there, never in the component.
  Anything that stands on the lot starts at `DECK_Y` (0.26u), not 0: the arch's road units were first drawn under the deck.
  Its supply and network come from the nearest canopy board (`siteArch.ts`, today canopy C's), and that board's feed is
  checked with the arch's load added (`siteCanopy.canopyBoards`, `archKva`): move the arch or a board and both tests rerun.
- **3D perf and phone tooling:** `scripts/perfHarness.mjs` (draw calls, triangles, memory, frame times
  per camera preset and profile; `?perf=1` shows the same probe on a real phone) and
  `scripts/phoneShots.mjs` (the phone cockpit in an emulated iPhone, both orientations). Both play a
  recorded run read-only and draw at High, like everything else.
- **The RTX tab needs the AWS Isaac box running.** Blank is normal when it is stopped. IP override:
  `localStorage.setItem('ottoq_omniverse_ip','<ip>')`.

## Viewer copy: ASD-STE100 (2026-10-05)

Chase, 2026-10-05: the twin is shown to investors and OEMs, and its text must be *"more concise and
direct."* Write all text a viewer reads in **ASD-STE100** (Simplified Technical English, Issue 9,
January 2025): **100%** for labels, statements, lists, status lines, buttons and tooltips; **about
80%** for narrative (the Background tab, the layer cards' *why* and *chosen*). STE alone does not
shorten text, so also cut detail that does not earn its place. Source:
[Wikipedia, Simplified Technical English](https://en.wikipedia.org/wiki/Simplified_Technical_English)
(the official PDF at asd-ste100.org refuses automated reads).

**Scope.** Text on screen: JSX text, titles, taglines, chips, tooltips, toasts, empty states, card
and feed lines built in `src/lib`. **Not** comments, console output, test names, ids and keys,
`refs` (code object names), text that comes from the engine database, or quotes (keep them verbatim).

**Rules.**
- One idea per sentence. A sentence has 20 words or fewer (25 in narrative); aim for 15.
- Active voice. Simple tenses. No *-ing* verbs in sentences ("the car charges", not "the car is
  charging"). Names of states and zones (Charging, Staging, Waiting) are names, so they stay.
- Keep the articles ("the", "a") in sentences. Labels and chips can be short ("Charger fault").
- No more than 3 nouns in a row. No idioms or metaphors. No marketing words.
- Simple words: use, make sure, show, start, stop, get, help, before, after, about, more, but, so.
  Not: utilize, leverage, ensure, via, in order to, prior to, approximately, indicate, obtain,
  terminate, initiate, facilitate, therefore, however.
- No semicolons and no dashes between clauses: start a new sentence. Parentheses only for a
  unit, an abbreviation or a number.
- 3 or more items: a vertical list where the component can show one, else short sentences.
- A narrative paragraph has 4 sentences or fewer (never more than 6).
- Numbers as digits, with units. Real clock in CT; the sim clock says "sim".

**One word, one meaning.**

| Use | For | Not |
|---|---|---|
| car | one vehicle, in sentences | vehicle, unit, asset (tab and feed titles may keep "Vehicles") |
| stall | a space a car stands in | spot, space, slot |
| fast charger / DCFC | a DC fast charger | rapid charger |
| standard charger / L2 | a level-2 charger | slow charger |
| bay | a wash, detail or service bay | station |
| booking | a held time window on a stall or bay | reservation, slot, hold (except "staging hold") |
| plan / step | what OTTO-Q schedules for a car / one operation in it | itinerary, leg, atom, task |
| run | one simulation run | session, scenario run |
| tick | one OTTO-Q decision cycle | cycle, beat |
| agent / pass | the AI language model / one call to it | AI, LLM, model (except in "model call") |
| planner / solver | the lexicographic, GPU, battery, heuristic or service-priority planner (`src/lib/publicNames.ts`) | a product name (see below), optimizer engine |
| the decide path | the deterministic part that makes every final decision | arbiter, deterministic core, kernel |
| safety shield | the rule layer that checks each decision | rule gate, guard ("gate" is the depot gate) |
| propose / decide | what agents and solvers do / what the decide path does | suggest, dispose, enact |
| ready / dispatch | a car with no open needs / a ready car sent out | released, deployed |

**No vendor product names on screen (Chase, 2026-10-07).** *"I want to remove all specific tool naming from our
descriptions ... rather terms like 'leverages Nvidia open source model for…'"*. A model or solver is named by what it
does, and a vendor only as the maker of the hardware or open model underneath: "the agent, on an NVIDIA open model",
"the lexicographic planner", "the GPU planner". Every viewer name comes from `src/lib/publicNames.ts`; text the app does
not write (a model's review, the agent's own summary and directives, an upstream error) goes through `publicText()`.
`publicNames.test.ts` parses every string literal, template and JSX text in `src` and fails on a product name with its
file and line, so add a name to the table, never to a component. **That scan cannot see a name that arrives as data**
(2026-11-10): the activity feed's `engine` column is the model's id on an agent decision
(`nvidia/nemotron-… -> cpsat_service`), and the agent has quoted `CLAUDE.md` in its directives. So never draw `engine`,
`agent_model` or a provider key as it comes: `proposedBy()` and `publicLabel()` name them, and a model's id is never
drawn. OTTO-PULSE and OrchestrAV carry `publicNames.ts`, `decisionText.ts`, `plainWords.ts`, `eventFeed.ts` and
`secondLoop.ts` verbatim (`src/lib/twin/`): change them here first. Sources for vendor facts go in a code comment beside the claim, dated, not in a link on screen
(a link names the product in its address). And the layer cards say how OTTO-Q is built without the formula: no code
object names on screen (`refs` stay in `layerInfo.ts` for engineers and tests).

**Honesty is not cut.** Keep every number with its denominator and unit, every run id, and every
word that limits a claim (simulated, in the twin, advisory, not yet, measured on run X). Never make a
claim stronger or add a fact. Cut history instead: dates of decisions, migration, check and finding
numbers (0412, G293), and anything said twice.

**Example** (Background tab). Before, 82 words: *"Every model and solver only proposes. The AI agent
chooses what the next decisions should optimize, solvers offer assignments, and one deterministic
path decides, behind the rule shield. The agent chooses among options the engine already allows; it
cannot book a stall or move a car itself ..."* After, 52 words: *"Models and solvers only propose. One
deterministic path decides. • The agent sets the goal for the next decisions. • Solvers offer stall
assignments. • The decide path checks each offer against the rules, then decides. No agent can book
a stall or move a car. A ledger records each call and its result."*

## Verify before you PR

```bash
npm run verify        # typecheck && vitest run && vite build
npm run layout:verify # if you touched geometry — rebuilds the seed and asserts no diff
MOTION_AUDIT=1 npx vitest run src/engine/motionAudit.measure.test.ts  # if you touched motion (~9 min)
```

`verify` ratchets only three windows of the motion audit; a change to `RailFlow`, `LaneGraph` or
`TwinMotionDriver` brings the audit's before/after table for all seven captures into its PR (pivots,
overlap by situation, stopped, stuck), and explains anything that got worse.

**Then look at it in the twin, 2D and 3D** — Chase, 2026-09-22: *"Make sure to always validate
against the twin 2D/3D for final confirmation."* The replays measure motion; they are not the
final word. `scripts/cockpitPlayback.mjs` plays a recorded run (`twinRun.fresh0922.json`: a fresh
start's dispatch wave) through the running cockpit (`npm run dev`), read-only, in either view — so
the hardest case can be watched without starting a run, which would purge the live one. Run it
against `main` too and compare. ⚠️ A headless browser in a sandbox renders 3D in software (~1 fps):
good for placement (stalls, lanes, headings, no interpenetration), not for smoothness — say so.
Seen once: with a second dev server running from a worktree whose `node_modules` was symlinked to
this one, the first logged "Re-optimizing dependencies" and its 3D view threw a duplicate-React
error (`reading 'useMemo'`) until restarted alone with `--force`. Give each server its own cache.
A sandbox without IPv6 cannot bind the dev server's default `::` host: run a second server as
`PORT=8093 npx vite --host 127.0.0.1 --port 8093` and point `--url` at it; if Playwright's bundled
browser is missing, pass the installed one with `--chromium`. `--cams @x:y:z/tx:ty:tz` frames any
world view (world x = 150 − plan x, z = 110 − plan y, y up).

⚠️ **This repo is Lovable-synced with two-way sync on `main`.** Chase's edits in Lovable commit
straight to `main` (as `gpt-engineer-app[bot]`), and merging your PR is picked up by Lovable
automatically. Fetch before you push. **Picked up is not published:** a merge updates Lovable's
editor and preview, never the live app (`otto-twin.lovable.app`), which changes only when someone
clicks Publish, then Update, in Lovable. Lovable's docs: "When you push commits, Lovable syncs your
code and updates the preview in the editor, but it never publishes", and "A merge does not change
your published app" (https://docs.lovable.dev/integrations/git-sync-overview, read 2026-10-21).
Seen the same night: PR #148 merged at 11:05 PM CT and the live app still served its old bundle
(`main-DihDiuro.js`). So a change is not live until the live bundle carries it: say which.
---

## The full context lives elsewhere

**Read this first, before any substantive work:**

```bash
git clone https://github.com/OTTOYARD/ottoyard-agent-context.git
```

That repository is the shared brain for agents on this project: architecture, the founder's binding
doctrine, the known-issues register, a ranked backlog, hard-won lessons, and a verbatim copy of the
79 memory files Claude Code accumulated while building this system. Start with its `README.md` and
`docs/16_FIRST_SESSION_RUNBOOK.md`.

## Rules that apply in every OTTOYARD repo

**⚖️ The law.** *OTTO-Q decides. OTTO-TWIN executes and owns world state. The renderer only draws.*
Decision-layer code that mutates world state is a defect on sight. Renderer code containing world
logic is a defect on sight.

**Branch, verify, PR. Never merge.** Chase Ballenger (founder) is the only one who merges. Branch as
`hermes/<slug>` or `claude/<slug>`, prove it works yourself, then open a PR whose description carries
**the evidence** — real numbers, real row counts, real screenshots — plus what you did *not* verify
and what could break. Half-done labelled half-done is fine; half-done labelled done is not.

**🚨 `git fetch origin` before you reason about anything.** The clones on the founder's Desktop have
been up to **77 commits behind**. Compare against `origin/main`, never local `main`. A branch still
existing is not evidence it is unmerged — check
`git rev-list --count origin/main..origin/<branch>` (0 means merged).

**Two identity traps.** `OTTOYARD` on GitHub is a **personal account, not an organization**
(`/orgs/OTTOYARD/...` returns 404 — use `/user/repos`). And GitHub **rejects pushes authored as
`chase@ottoyard.com`** — commit as a noreply identity.

**Three Supabase projects — the engine is `gxdrcyphqjzjsuhxuqtg` (otto-q-core, us-east-1).**
`ycsisvozzgmisboumfqc` is the **OTTOYARD MVP** (us-east-2): the original demo backend, OrchestrAV's
auth/billing/retail (`ottoq_ps_*`) home, and the live intelligence pipeline (`intelligence_events`,
written every ≤3 min by its own pg_cron + `intelligence-*` edge functions) — active, never the
engine. `sovyxwtrqfmizelrammm` (Fleet Dashboard) is INACTIVE with zero live callers. ⚠️ **Every
`supabase/config.toml` in every OTTOYARD repo points somewhere else** — at dead refs
(`hfjaofyfxsyniohdfacg`, `odhpbdhnpcrjeaxvbrzd`), at the MVP, or at a placeholder. The real ref is
hardcoded in client code instead. **Pass `--project-ref gxdrcyphqjzjsuhxuqtg` explicitly to any
Supabase CLI command that writes.** (DB labels reconciled 2026-08-18 by Run 1 C1 — see
`SYSTEM_TOPOLOGY.md` in `otto-q-core`.)

**Never disable pg_cron job 12** (`ottoq-demo-metronome`). It **is** the simulation run engine.
Disabling it stops every run while everything still looks green.

**Honesty about numbers is a hard requirement here.** Always state your denominator. Never quote
`vehicles_turned_around`, `fleet_ready_pct`, or `gate_backlog` — they are final-frame instantaneous
counts that structurally penalise OTTO-Q. Interrogate the baseline before believing a win: it has
been invalid twice, both times in our favour. Read
`ottoyard-agent-context/memory/reference_ottoq_real_edge.md` before quoting any comparative figure.
