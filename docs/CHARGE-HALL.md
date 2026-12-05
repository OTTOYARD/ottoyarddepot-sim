# Enclosed charging halls: a first look

**Status:** Chase said go on 2026-11-30. Built in the twin (section 7): the walls and door openings, drawn in 2D and
3D; the twin's word on whether the doors work or stand open (otto-q-core 0850); and curtains that move for each car.
The 3D view sees through the walls and the doors that are down. Door faults are built (otto-q-core 0859, 0860, and
the renderer, 2026-12-04); door time is not a visit step, by decision (section 7). **Asked by Chase, 2026-11-30:** *"we need to explore making the
charging canopies wider and incorporating some type of covering/walls so that the robotics and chargers and stalls are
protected somewhat from weather (rain, ice, etc.) I'm envisioning some type of metal building, almost like large storage
units, where garage doors can be lifted automatically when a vehicle arrives for its service. The door can open when
triggered by vehicle arrival, close after it enters and then opens and closes to release the vehicle. Doors can stay open
during more mild months/weather ... I think you will just need to space the charging columns wider apart, and probably
make taller with overhang extended further."*

External facts carry a source and the date read. Numbers about the depot are read from `src/lib/sitePlan.ts` and the
robots' specs on 2026-11-30, or computed here and marked so.

## 1. What the depot has today

- 3 canopies, each 30 u wide and 84 u long (14.4 x 40.2 m), open on all sides, a roof at 5.0 m at the eave and 6.2 m at
  the ridge (`CANOPIES`, `CANOPY_EAVE_U`, `CANOPY_RIDGE_U`).
- Each holds 2 rows of 5 fast-charger stalls, nose to nose at the spine, angled 60 degrees to a one-way lane. A car turns
  in nose first and backs out the way it came.
- Stalls stand 6.70 m apart along the row. Each lane's centre is 3.83 m from the canopy's edge. (Since the canopies
  were spread on 2026-12-03 this holds for the 2 outer lanes. The 2 inner lanes stand 8.37 m and 8.25 m from the roof
  edges on each side: section 8.)

## 2. Does a car fit through a door, and behind it?

Computed for the yard's car (4.69 x 1.91 m), turning in on the 11 u radius the yard drives:

| Question | Answer |
|---|---|
| Opening the car's body sweeps where it crosses today's canopy edge | 2.34 m (a straight crossing at 60 degrees is 2.21 m; the car is still turning there) |
| Door width with the depot's 0.72 m clearance each side | about 3.8 m. Use 4.0 m. |
| Wall left between 2 doors at the 6.70 m pitch | 2.7 m |
| Room behind a parked car's tail to a wall on today's canopy edge | 1.32 m |
| Tallest fleet vehicle against a 3.0 m door | 2.04 m (the Ojai's roof lidar) |

**CORRECTED 2026-11-30, when the walls were built: a wall on today's roof edge does NOT hold every stall.** The table
above asked only about the car. Tested against everything under the roof (`src/lib/structurePlan.hall.test.ts`), a wall
on the roof edge stood 0.60 m inside the west column's arm rail beds, which run 0.43 m past the roof edge, and 0.43 m
inside the first charger cabinet at the north end. So Chase's "wider" was right, and for the robots, not the car:

- **The side walls stand 1.20 m outside the roof edge, and the end walls 0.96 m** (`HALL_SIDE_SETOUT`, `HALL_END_SETOUT`).
  A hall is 16.7 x 42.1 m to its walls. The lanes did not move: a lane's centre is now 2.63 m from the wall. (The 2
  outer lanes still are. The 2 inner lanes stand 7.18 m and 7.06 m from the walls since 2026-12-03: section 8.)
- **The door is 4.2 m, not 4.0.** With the wall nearer the lane, the car is earlier in its turn when it crosses the wall
  line and sweeps 2.68 m of it (computed). The door's centre also leads the stall's axis by 0.19 m, toward the side the
  turning car sweeps more. Walls between doors are 2.50 m.
- **Measured in the twin's own motion** (30 cars docking at 30 posts, `TwinMotionDriver.dcfc30.test.ts`): the least a
  moving car keeps from a hall wall is 0.54 m. The nearest wall to a parked car is 2.32 m, and to a charger, arm bed,
  column or canopy plant 0.53 m. The 2 recorded runs replay with no car in a wall.
- A metal roof strip carries the roof from the canopy's edge to the walls, and on for 1.5 m as an awning over the doors.
- The largest fleet vehicle is 5.03 m long, 0.34 m more than the yard's car. On the same paths it keeps 0.50 m.

Measured since (section 7): the back-out at the 30-post build, and the largest fleet body on the same paths.

## 3. One hall a canopy, not a unit a stall

Chase's picture is storage units: a door a stall. I recommend the doors, and no walls between stalls inside:

- **Between 2 parked cars there are 3.89 m**, and they already hold the charger, the charge arm on its rail and the clean
  arm's mast working the next car's far side. A wall there needs each stall about 1 m wider: 5 m more a row.
- **Walls between stalls blind the guards.** The floor scanner on each charger watches the gap beside it and the next
  car's far side (`docs/ROBOT-VISION.md`). A partition cuts that view, and each unit would need its own.
- **One hall is one roof, one set of sprinklers and one ventilation system**, and a technician can walk the row.
- A door a stall still gives the picture Chase describes from outside: a row of doors, each opening for its car.

## 4. What this changes for the guards

Chase approved a scanner at the open end of each charger row, 6 in all, and left their mounting to me. With walls, a
row's open end becomes the hall's end wall. The scanner goes on that wall: no post in the yard, no new obstacle beside a
lane. **CORRECTED 2026-11-30 when they were built:** a west column's end car is 8.33 m from its end wall, past the
scanner's 4.0 m field. (An east column's is 2.59 m, within it.) So all 6 stand on 0.9 m posts inside the hall, where
the next charger would stand, as one design. And with the doors down, no one walks in from the yard:
the hall itself becomes the first guard, and the scanners watch only people already inside.

## 5. Issues, and which I cannot settle alone

1. **Fire and building code: a fire protection engineer and the local authority decide this, not us.** An open canopy
   is a shade structure. A closed hall with 10 vehicles on 350 kW chargers is a building, and codes treat it as one.
   Secondary summaries read 2026-11-30: NFPA 88A's 2023 edition requires sprinklers in all parking garages, open or
   enclosed ([CSE Magazine](https://www.csemag.com/new-parking-garages-must-deal-with-more-robust-fire-protection-requirements/));
   one fire department asks for an Extra Hazard Group II design, 0.40 gpm/ft2, over spaces with chargers
   ([San Francisco Fire](https://sf-fire.org/429-sprinkler-protection-requirements-parking-spaces-electric-vehicles-charging-stations));
   enclosed structures need mechanical ventilation. I did not read the code text itself, and Nashville's adopted
   edition and amendments are not checked. **This can change the cost more than anything else here.**
2. **Heat.** Each hall holds 10 chargers of 350 kW. ASSUMPTION (no source read): about 5% of that leaves as heat, so up
   to about 175 kW a hall at full load. A closed hall needs louvres and fans sized for it, and they must work with the
   doors down. Open doors in mild weather do this for free.
3. **A door is a new thing that can fail, and a failed door must never hold a car** (otto-q-core rule 9). So: it fails
   open or has a manual release; OTTO-Q treats a stuck door like a faulted charger and sends the car elsewhere; and the
   twin draws door faults at a rate, so OTTO-Q is tested against them.
   **As built (0859, 0860, 2026-12-04):** a stuck post takes no car, and a car bound for it goes to another post. A car
   already inside is not cut short: it completes its charge and then stays in the post until a technician frees the
   door, because a car cannot drive through a door that is down. So a stuck door does hold a finished car, for the
   repair time. That time is an assumption (30 minutes, R-24), and so is whether the door has a manual release that one
   person can use faster (R-24 question 5). Chase accepted this on 2026-12-04: the finished car waits for the repair.
   0861 also stops a car being sent into a stuck post by a command issued before the door stuck.
4. **Door time is added to every visit.** The door trade's "high speed" class opens at 32 in/s or more and closes at
   24 in/s or more ([DASMA 403](https://www.dasma.com/wp-content/uploads/2024/01/DASMA403.pdf), read 2026-11-30): about
   4 s up and 5 s down for a 3.0 m door (computed). 4 movements a visit is under 20 s. A common sectional garage door is
   several times slower. Exterior doors also carry a wind rating, and it differs standing and moving: one maker lists
   50 mph static and 30 mph operating ([DASMA guide](https://www.dasma.com/wp-content/uploads/pdfs/features/SpecHighPerformanceDoors_Fall2017.pdf),
   same date). Nashville ice on a door's bottom seal is a known nuisance: heated sills or a breakaway bottom bar.
5. **Who opens the door.** OTTO-Q, as part of the car's plan: it knows which car is due at which stall. The door opens
   when the car is on its lane, a camera at the door confirms the opening is clear before it closes, and the door's own
   edge sensor (every powered door has one) is its safety. No new lidar or radar. In mild weather a depot setting holds
   every door open, and the twin's weather can drive that setting.
6. **The twin must still show the robots.** The robots are the proof, and walls hide them. The 3D view needs a cutaway
   or see-through walls from outside, as the roofs already fade when the camera looks down.
7. **The solar roof, the clean arms' steel and the canopy plant stay.** The clean arm hangs from the roof steel, 4.25 m
   up. Walls and doors hang on new columns on the edge lines. Nothing inside moves.
8. **Standard chargers.** At the 30-post build all 3 canopies are fast-charger canopies, so all 3 become halls.

## 6. If Chase says go: the build, in order

1. Measure: each fleet vehicle's swept opening at the wall line, turning in and backing out, on the recorded runs.
2. Site plan: walls, door openings, end walls and awnings as structure solids, so every recorded car is driven against
   them. Widen each canopy by what step 1 shows, and move the gap lanes with it. Full motion audit, before and after.
3. The hall in 3D and 2D, with doors that move and a cutaway view.
4. Engine: a door state for each stall that the twin owns and OTTO-Q commands, door time in each visit, door faults,
   and the mild-weather setting.
5. The guards: the 6 row-end scanners on the end walls, and the canopy safety controller.

**Needed from outside before real construction, not before the twin:** a fire protection engineer's read of the adopted
code for an enclosed fast-charging hall, and a door maker's data for a 4.0 x 3.0 m exterior high-speed door (wind rating,
cycle life, ice).

## 7. What is built (2026-11-30)

| Part | Where | State |
|---|---|---|
| Hall footprint, walls, door openings | `src/lib/structurePlan.ts` (`hallRect`, `hallDoors`, `hallWallRuns`, `hallWallSolids`) | Built. In `allStructureSolids`, so every motion test drives against them. |
| Walls, daylight panels, door hardware, roof strip, awning | `src/components/canvas/three/ChargeHall.tsx` | Built. Every door is drawn up. `shut` takes the doors that are down. |
| Walls and door marks on the 2D plan | `src/components/canvas/DepotSVG.tsx` | Built. |
| Whether the doors work or stand open | otto-q-core `0850`: dials `hall_doors` (1 at the twin depot) and `hall_doors_work_below_c` (10 C, an assumption); `public.ottoq_hall_doors`; the snapshot's `hall_doors` | Built and applied 2026-11-30. The doors work when the air is colder than the dial or it rains, and stand open otherwise. No decision reads it. |
| Which door is open, and curtains that move | `src/engine/motion/hallDoorGate.ts`, `HallDoorCurtains` in `ChargeHall.tsx` | Built. A door opens for the car bound for its stall from 21.5 m, stays open while a car moves inside by it or stands across its line, and is down otherwise. Up in 4 s, down in 5 s, at the playback speed. |
| Door faults, and what OTTO-Q does about a stuck door | otto-q-core `0859` (dial `hall_door_faults`, 1 at the twin depot; `public.ottoq_hall_door_faults`, `public.ottoq_hall_doors_tick`, the snapshot's `hall_doors.stuck`) and `0860` | Built and applied 2026-12-04. While the doors work, the twin draws stuck doors at 0.05 per 1,000 door-hours and frees each after 30 minutes (both assumptions, R-24). A stuck post takes no car: its charger goes Unavailable if it is empty (OCPP's ChangeAvailability), a car reserved to it is replanned, and its bookings are released. A car inside completes its charge and stays until the door is freed: no mover can take it out (0860: the dispatcher, the seats, the bays and a direct write all refuse). |
| Door time in a visit | (decision) | Not a visit step, decided 2026-12-04 under the delegation (0859 section 0); Chase can reverse it. A door takes 4-5 s each way against minutes of charge. |
| A stuck door on the screen | `hallDoorGate.ts` (`readStuckDoorStalls`, `doorShut`), `chargerFaults.ts` (kind `door`), `ChargeHall.tsx`, `Stall.tsx`, `StallTooltip.tsx`, `ChargersDownChip.tsx`, `TwinMotionDriver.ts` | Built. The door stays down with a hazard band and opens for no car but the one inside. The post reads "door stuck" in the chip, the badge, the tooltip and the charger list, with the repair time; the motion driver keeps the post occupied while its car is inside. |
| Row-end scanners, cabinet-back scanners, canopy safety controller | `structurePlan.rowEndScanners`, `cabinetBackScanners`; `src/lib/canopyGuard.ts`; drawn by `ChargeHall.tsx` and the 2D plan | Built in the twin. The row-end scanners stand on posts inside the hall, not on the end walls: a west column's end car is 8.33 m from its end wall, past the scanner's 4.0 m field. Building the guard found that no riser scanner can see a car's far side, so 24 cabinet-back scanners were added (`docs/ROBOT-VISION.md` section 2). The cabinet-back scanner and its cable are in the charge arm's CAD. The canopy safety controller stands in each canopy's board (`src/lib/siteGuard.ts`, 2026-12-04): a safety link to each cabinet (`CHG-SLK`) and a stop cable to each clean arm (`CLN-SST`) are in the arms' cable schedules, and every one of the 60 fields has a stop path traced cable by cable (`docs/OTTO-ROBOTICS-CAD.md` finding 29). |
| See into the stalls (the cutaway) | `HallXray` in `ChargeHall.tsx` | Built. The walls, roof strips and door curtains fade to 14% for every camera but a far, level one (over 62 m from every hall and under 12 degrees down). A door that is down still reads as down: its frame, hood and jamb guards stay solid. |
| Back-out at the 30-post build; the largest fleet vehicle | `TwinMotionDriver.dcfc30.test.ts` | Measured, below. |

Measured (`TwinMotionDriver.dcfc30.test.ts`, 30 cars to 30 posts, doors working):

- Driving in: 144 samples of a body across a door's line, none with that door down.
- Driving in, then 20 of the 30 backing out at once past the 10 that stay: 20 of 20 left, 454 door-line samples, none with
  the door down, no car in a wall, no car touching a parked car. The least a moving car kept from a wall is 0.54 m.
- The same paths with a body as long as the longest fleet vehicle (5.03 m) and as wide as the widest (2.00 m): 0.50 m.

Seen on screen, 2026-11-30:

- A recorded run with the doors working (`scripts/hallDoorShots.mjs`): `docs/pr-shots/charge-hall/doors-working-cutaway-*.jpg`.
- **A live demo run** (aeb8bb35, stopped after the check): the twin's weather was 9.6 C, so its snapshot said `working`,
  the yard read `working`, and cars charged behind doors that were down and see-through
  (`doors-live-run-*.jpg`, `scripts/hallDoorShots.mjs --run`).

The daylight panels over the doors are translucent, so the arms under the roof stay in view from the yard.

## 8. The halls stand twice as far apart (2026-12-03)

**Asked by Chase, 2026-12-03:** *"the charging columns are too close together. The far "left' charging enclosure needs
to be shifted further left into the open space. and then the middle column/structure can then move over as well.
Probably need to at least double the space in between them, and then make sure the lines on the ground are correct."*

| | Before | Now |
|---|---|---|
| Canopy A's roof (plan x) | 88 to 118 | 52.5 to 82.5 (17.0 m west) |
| Canopy B's roof | 135 to 165 | 117.5 to 147.5 (8.4 m west) |
| Canopy C's roof | 182 to 212 | 182 to 212 (not moved) |
| Wall to wall, A to B | 5.7 m | 14.4 m |
| Wall to wall, B to C | 5.7 m | 14.1 m |
| A car on an inner lane to the nearest hall wall | 1.91 m | 6.2 m (A to B), 6.1 m (B to C) |
| A car on an outer lane to its hall's wall | 1.67 m | 1.67 m |

- **The gaps are about 2.5 times what they were** (30.0u and 29.5u against 12.0u). The spread is centred on the exit: the lane between A and B stands on the
  exit's own line, so one junction on the south collector serves the lane and the exit (`LaneGraph`, node `S_eg`).
- **The 4 lanes are derived from the canopies** (`sitePlan.GAP_LANES`): each outer lane 8u (3.83 m) from its roof edge,
  as before, and each inner lane in the middle of its gap. The stalls, their doors, the arms and every robot moved with
  their canopy, so nothing inside a hall changed.
- **The paint was in the wrong place, and it was so before this change too.** A charger car drives its lane on the
  lane's own line: it turns in from that line (`chargerTurnIn`) and backs out onto it (`chargerBackOut`). Measured beside
  hall A, the docking cars' centres stood at the lane's x. But the lane graph gave these lanes the 3.2u (1.53 m) offset of
  any one-way lane, so the paint drew each lane 1.53 m east of its cars: off the middle of its gap, half off its
  pavement in the 2D plan, and west of canopy A 0.43 m into the hall's wall. The graph now says where the cars drive
  (offset 0, `LaneGraph.setDriveOffset`), so the lane's band, its arrows and its stop bar stand on that line, in 2D and
  3D. `lanePaint.test.ts` holds the paint to every charger stall's turn-in line and 0.96 m off every hall wall.
- **A lost stop bar.** The lane between A and B starts at the exit's junction now, and the paint named a gap lane by its
  first node's name only, so that lane lost its stop bar in both views. Fixed (`lanePaint.classify`).
- **What did not change:** the least a moving car keeps from a wall is still 0.54 m (through its own door), 0.50 m for
  the largest fleet body.
- **A hall door waited too little for a car that backs out.** With a lane 15u from the walls, a car backs straight out
  at its stall's 60° past the wall before it swings, and at that angle its body reaches 5.24u across the wall line. A
  door waited for 5u, so on the 30-post back-out a door came down on a body's corner at 8 samples. A door now stays open
  while the body reaches across its line, by the car's heading, plus 0.3u (`hallDoorGate.bodyReachX`,
  `DOOR_BODY_MARGIN`). No door comes down on a car.
- **The back-outs end nearer the south collector.** A back-out into a lane between two canopies reverses 11u further
  along its stall's axis before it swings, so it ends about 5u further south. The nearest tail now stops 1.24u (0.59 m)
  short of the collector's westbound stream at the 30-post build, against 6.43u (3.08 m) on main, and 0.54u (0.26 m) as
  built with L2, against 5.73u. Both still end short of the stream, so no back-out waits for collector traffic: the
  driver holds one whose tail comes within 0.3u of it (`COLLECTOR_TAIL_MARGIN`). Main's AGENTS.md said 1.0u, a figure
  from before the collectors were centred (2026-11-18).
- **A route that the centre line opened, and that is closed again.** With the lanes on their own line, the west lane
  (x 44.5) came within `routeOff`'s reach of the west column's turn-ins (x 24.5, 20u off), and from the gate its route was
  about 5u shorter than the west avenue's. Replayed on live0922, 31 routes to 17 west-column stalls rode the west lane
  north and turned left off it between its ends, across the strip and both streams of the west avenue. LIGHT-02's and
  LIGHT-03's centres stood inside a moving car's body. Main had no such route. A car now leaves a charging lane only
  at its north end, and only straight on (`LaneGraph.setExitAtEndOnly`). A charger car reaches its stall by its own
  turn-in, so no car needs to leave a charging lane anywhere else. Replayed again on all 5 captures: no route leaves a
  charging lane between its ends. 7 leave one at its north end, straight on into wash bay 1 or the stall at x 225 north
  of the collector (main: 2, the second kind). The light poles read as on main (next item; section 9 has since moved
  them). `parkDirect.replay.test.ts` holds every staging stall's route to this, from the gate queue and from two
  charging lanes.
- **Pre-existing, closed 2026-12-04 (section 9): cars clipped the west light poles' footings.** `sitePlan.LIGHT_POLES`
  was not in the structure set, so `structureClearance.replay.test.ts` could not see a pole. On main and here, cars
  passed up to 0.65u (0.31 m) into the footing of LIGHT-01, 02 or 03 (x 38). This item said those were cars that turn
  left off the west avenue into a west-column stall. They were not: read in the replay, each was a west-column
  back-out's tail at its cusp (section 9).
- **The motion audit, main against the spread halls with the lanes on their centre line** (all 7 replays,
  `motionAudit.measure.test.ts`, 2026-12-04 01:10 UTC, and again at 01:54 UTC with the fix above: every figure below
  the same; totals count the long chase1006 replay once, not its 30-minute start as well):

  | | main | now |
  |---|---|---|
  | Contact with a structure, spin steps, lock cycles, cars off the map, hairpins | 0 | 0 |
  | Samples of a car on its route that stood still 10 s or more | 8 | 3 |
  | Turns of 90 degrees or more in one car length of travel | 224 | 211 |
  | Turns of 45 degrees or more in one car width of travel | 406 | 366 |
  | Overlap samples in the geometry check | 24 | 24 |
  | Overlaps seen on screen | 2 | 2 |
  | Rail kinks of more than 60 degrees | 6 | 8 |

  The 2 overlaps on screen are the same as on main: a car that passes a parked car at STAGE-51. The 24 overlap samples
  are the same total, at some new places (busyday: 1 more at a south junction and 2 fewer side by side; live0922: 1
  between opposing cars on the south collector at x 180; chase1006: 1 more at the north-east junction and 1 more at the
  west staging rows; live0922rec: 2 fewer). Three new rail kinks start a forward rail after a car backs out of a
  staging stall, and one kink of main is gone. Two are at STAGE-51 (65 degrees): the west lane's mouth is now 14.5u
  from the depot's south-west corner, so the rail out of that stall turns more. One is at STAGE-69 (170 degrees): the
  lane between B and C now starts 2.4u west of that stall, so a car that backs out of it, bound north up that lane,
  ends its reverse with its nose away from the lane. The audit counts no spin step and no stopped car there. Cars
  stand stopped for less of the time in the two busiest replays (busyday 6.7% to 5.8%, live0922 2.9% to 2.5%) and for
  about the same time in the others. In 3 replays, 1 or 2 fewer trips end in the same time (live0922 255 to 253): the
  drives to canopies A and B are up to 17 m longer. One test budget went up for the same reason: the flow test's longest
  trip, a car that backs out of a canopy B stall and loops the ring back to it, went from 476u in 64.2 s to 550u in
  81.2 s, so its time bound went from 80 s to 85 s, with a new bound of 560u on its distance.
- **The lanes on their centre line, against the halls moved with the old paint:** the same audit with the paint 3.2u
  east of the cars read 3 overlaps on screen and 4 samples of a car still for 10 s or more. The new one on screen, at
  40 s into chase1006, was two moving cars at the mouth of the lane between B and C, one of them stopped 10 s behind the
  other. With the lanes on the cars' line, that replay reads as main again (2 on screen, no car still for 10 s). The
  other figures did not move.
- **Feeds (measured on the site plan):** DCFC-01's feeder 60.3 to 43.3 m; canopy A's board feed 117 to 100 m and its
  fibre 81.5 to 64.5 m; the air main to canopy A 20.1 to 37.5 m. The 30 posts' feeders are now 43.3 to 153.6 m (98.4 m
  on average).
- **The engine knows:** otto-q-core 0853 moved the 20 stalls, the 2 canopy structures, their 2 end-cap poles and the
  56 build-out entries on canopy B's columns. Checked on demo run a8138998: every fast charger seated a car at its new
  place, with no stall overlap and no car outside the fence.
- **Pre-existing, closed 2026-12-04 (section 9):** each canopy's end-cap light pole (LIGHT-07, 08, 09) stood at the
  south end of its spine, its centre 0.7u (0.33 m) inside the outer face of the hall's south wall. It moved with its
  canopy.

## 9. The light poles' footings (2026-12-04)

Chase, 2026-12-03: "Go ahead and fix the light pole footings too."

- **What was wrong.** Each pole stands on a round concrete footing 0.7u (0.33 m) in radius, its top 0.50 m above the
  deck. No solid set held the footings, so no test drove a car against them. Replayed on all 5 captures with the halls
  spread (section 8), cars drove through 3 of the 11: LIGHT-01, 02 and 03 (x 38), by 0.40u, 0.56u and 0.63u (0.19,
  0.27, 0.30 m). Each was a west-column staging car's back-out: it reverses east to a cusp near (33.8, y - 6.8), and
  its tail corner reaches x 37.6 to 37.9, past the footing's west edge at 37.3. No moving car came within 3.6u of a
  canopy end cap (y 165.3), but each end cap's footing stood in its hall's south wall (y 165.6 to 166.0), and its pole
  under the hall's roof.
- **What changed.** The footings are solids (`structurePlan.lightPoleSolids`, in `allStructureSolids`), so the
  clearance replay, the motion audit and corner widening see them. The west poles move to x 40, on the strip between
  the west avenue's paint (x 37.2) and gap lane 0's (41.3), at y 57, 109.5 and 153.5, between canopy A's west-column
  rows: a car that turns off gap lane 0 into one of those stalls swings its tail over the lane's paint about 2u south
  of its row. The end caps move to y 167.5: the footing is 0.8u (0.38 m) off the wall's outer face and 2.1u inside the
  south collector's paint (y 170.3). The seed writes each pole's footprint as its footing, centred on the pole (it was
  a 1.5 ft square with its corner on the pole).
- **Measured, replayed on all 5 captures:** the least gap from a car body to each footing, for the one body the
  traffic model drives (9.8 x 4.0u) and, at the same poses, for the largest fleet model the yard draws (Lucid Gravity,
  5.03 x 2.0 m):

  | Pole | Where | Car body | Largest model |
  |---|---|---|---|
  | LIGHT-01 | west strip, y 57 | 2.36u (1.13 m) | 2.03u |
  | LIGHT-02 | west strip, y 109.5 | 1.46u (0.70 m) | 1.13u (0.54 m) |
  | LIGHT-03 | west strip, y 153.5 | 1.46u (0.70 m) | 1.21u |
  | LIGHT-04, 05 | temp block, north caps | 1.75u (0.84 m) | 1.66u |
  | LIGHT-06 | temp block, south cap | 2.45u (1.17 m) | 2.36u |
  | LIGHT-07 | canopy A end cap | 3.30u (1.58 m) | 3.12u |
  | LIGHT-08 | canopy B end cap | 1.42u (0.68 m) | 1.14u |
  | LIGHT-09 | canopy C end cap | 1.83u (0.87 m) | 1.55u |
  | LIGHT-10 | battery yard | no car within 12u | |
  | LIGHT-11 | north-east corner | 4.73u (2.26 m) | 4.51u |

  The clearance replay counts no car body inside any footing (`structureClearance.replay.test.ts`). The motion audit
  read the same on all 7 captures before and after, with 0 structure contacts, and its event file came out byte for
  byte the same (md5 373ea0274ee96899cfa6c1ccf9d95fd4): no recorded movement changed when the footings became solids.
- **The layout guard.** Its tightest structure against a lane body is now LIGHT-02 against gap lane 0, 2.67 ft, where
  it was LIGHT-02 against the west avenue, 2.98 ft. A lane body is a design vehicle's width about the drive line, not
  a car's path; the replays measure the cars. The east poles did not move, but their footprints grew and are now
  centred: LIGHT-04 and 05 stand 0.89 ft from stall 1's painted box (was 1.99 ft), and LIGHT-06 1.99 ft from stall 12
  (was 1.58 ft).
- **Held by** `structurePlan.test.ts` (each footing 1u off the body of a car on any lane's drive line, and in no other
  solid; LIGHT-10 stands 0.3u outside the battery yard's fence, which it lights) and `sitePlan.canopies.test.ts` (each
  end cap outside its hall and off the collector's paint).
- **The engine knows:** otto-q-core 0854 wrote the 11 rows from the seed. The database had drifted further than the
  twin: LIGHT-03 still stood in the south collector and LIGHT-04 to 06 in the east avenue, where they were seeded on
  2026-08-06. Nothing a run calls reads those rows, so no demo run can show the change; the replay is the check.
