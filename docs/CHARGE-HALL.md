# Enclosed charging halls: a first look

**Status:** exploration, 2026-11-30. Nothing is built. **Asked by Chase, 2026-11-30:** *"we need to explore making the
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

**So the car does not ask for a wider or taller building.** A wall on today's roof edge, with a 4.0 m door for each
stall, holds every stall as it stands. Reasons to grow it anyway, each modest:

- 1 m more each side (30 u to about 34 u) gives the door its tracks and header, and 2.3 m behind the tail in place of 1.3.
  The 4 gap lanes then move about 1 m each. Their directions do not change.
- An awning of about 1.5 m over each door keeps rain and ice off the opening and off a car waiting for its door.
- The largest fleet vehicle is 5.03 m long, 0.34 m more than the yard's car. That margin is in the 1 m above.

Not yet measured: the swept opening for each fleet vehicle and for the back-out, on the recorded runs. That is the first
build step (section 6).

## 3. One hall a canopy, not a unit a stall

Chase's picture is storage units: a door a stall. I recommend the doors, and no walls between stalls inside:

- **Between 2 parked cars there are 3.89 m**, and they already hold the charger, the charge arm on its rail and the clean
  arm's mast working the next car's far side. A wall there needs each stall about 1 m wider: 5 m more a row.
- **Walls between stalls blind the guards.** The floor scanner on each charger watches the gap beside it and the next
  car's far side (`docs/ROBOT-VISION.md`). A partition cuts that view, and each unit would need its own.
- **One hall is one roof, one set of sprinklers and one ventilation system**, and a technician can walk the row.
- A door a stall still gives the picture Chase describes from outside: a row of doors, each opening for its car.

## 4. What this changes for the guards (and why the 6 row-end scanners wait)

Chase approved a scanner at the open end of each charger row, 6 in all, and left their mounting to me. With walls, a
row's open end becomes the hall's end wall. The scanner goes on that wall: no post in the yard, no new obstacle beside a
lane. So I have not built the posts. They are part of the hall. And with the doors down, no one walks in from the yard:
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
