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
- Stalls stand 6.70 m apart along the row. Each lane's centre is 3.83 m from the canopy's edge.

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
  A hall is 16.7 x 42.1 m to its walls. The lanes did not move: a lane's centre is now 2.63 m from the wall.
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
