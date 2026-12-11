# OTTO-TIRE v2: two robot arms and a wheel wall (design proposal)

**Status, 2026-12-04 (2:55 PM CT): accepted, built, and the yard runs it.** Chase, 2026-12-04 (UTC): *"Stage 1 then
stage 2, go build the CAD"*, then *"Go build the next phase: switch the yard to v2"*. Stage 1 (2 arms, 2 wheel walls,
2 tool stations) is the CAD model `tire_cell`, and it is the one tire machine in the twin: the yard's 3D view, the 2D
plan, the Robotics tab, the bay's feed and the cockpit facts all use it. The first machine's model (`tire_bay`) is
retired. Section 12 says what is built, what changed from this proposal while building, and what is not built yet
(wheels drawn in the yard, the website, the engine, stage 2's turn stand). `docs/OTTO-TIRE.md` still describes the
first machine and is kept as its record.

Chase, 2026-12-03: *"when tires are taken off of the vehicle, there's no way to return them to a rack. There's also no
rack or storage with tires on them for robotic arms to select tires and then place them on the vehicle ... This is
leading me to think that we need actual arms instead of a full apparatus or arch of some sort. They still need to be
raised off the ground, and then bolts removed, tire removed, placed on a used rack, new tires put on, and then bolts
secured back on, and then vehicle lifted back to the ground. ... We will also need to have tires stored for both used
tires that have been removed and new tires waiting to be placed on the vehicle."*

![Plan of one service bay](otto-tire-v2/plan.png)

![Section at a front axle](otto-tire-v2/section.png)

Both drawings are to scale and come from `cad/studies/tire_cell_v2.py`, which also prints every number in section 4.

## 1. What is wrong with v1

Read from `docs/OTTO-TIRE.md`, `tireSpec.ts` and the yard's screenshots (`docs/pr-shots/otto-tire`):

1. **No wheel is ever drawn off the car.** v1's own open-items list says so: "no wheel is drawn on a head or in a rack
   yet". The program does carry old wheels to a rack and new ones back, but the viewer sees empty frames and a head
   that moves with nothing in it.
2. **The storage is 4 floor cradles a side: 2 NEW and 2 OLD.** That is one car's set. A second replacement the same
   day needs a person in the bay first. The cradles do not read as storage.
3. **The portal is a large machine for a small job.** A 7.1 m beam on 2 floor rails
   carries 2 heads that each need 4 more axes (trolley, slew, Z, tilt). The head has one camber axis, so it cannot
   match a wheel that stands steered or toed.
4. **Every nut is tightened to full torque with the car in the air.** Tesla's Model Y service manual lowers the car first
   and then tightens the nuts to 175 N m (source 4). A portal's head cannot follow the wheel down without a longer Z axis.

## 2. The decision

**Yes to arms. One six-axis industrial arm each side of the car, on a track set in the floor, with v1's wheel head
hanging from its wrist, and a wall of stored wheels behind each arm.** The in-ground lift stays as built.

| | v1 (today) | v2 (proposed) |
|---|---|---|
| Carrier | portal on 2 floor rails, 2 trolleys, 2 slews, 2 Z axes, 2 tilts | 2 six-axis arms (210 kg, 2.65 m class), each on a 7th-axis track in the floor |
| Head | 5 nutrunners, 2 grip rollers, cover cups, 2 cameras | the same head, plus a top finger, a force sensor and a tyre-valve radio reader |
| Storage | 4 floor cradles a side (2 NEW, 2 OLD) | a wheel wall a side: 7 columns x 2 tiers = 14 cells, 28 a bay |
| Wheel's angle | camber only (±6 degrees) | any: the arm matches camber, toe and steer from the cameras' reading |
| Final torque | in the air | seat torque in the air, final torque with the car on the floor |
| Lift | in-ground twin post | unchanged |
| Floor beside the car | clear (portal parks at the exit end) | track covers flush with the floor; arms park at the exit end for a technician's work |

Why bought arms and not our own: the head and the heaviest wheel are 158 kg at the wrist. An arm of that class is a
mature bought product (1,090 kg, with safety-rated position and speed monitoring), and a wheel
head on an industrial arm is how car plants have fitted wheels for decades (source 3) and how the one company doing
this in tire shops does it (source 2). We design the head, the wheel wall, the tool station, the track's pit, the cell
and its electrical design to the last screw. The arm and the track are drawn as the bought machines they are, with their
true joints, limits and interfaces, as the arrival arch is.

The v1 study rejected "2 arms on floor tracks" for 2 reasons. Both were true of the arm it studied and are not true
here. (a) *A wheel and its head are past what the OTTO-CHARGE ARM's arm carries*: true, so v2 uses a 210 kg arm.
(b) *The turn between the car and the racks swept 1.3 to 1.5 m and did not fit 4.21 m*: a six-axis arm does not turn its
tool round a fixed mast. It folds, and its base's rear swing is 0.80 m (class figure). Section 4 measures the fit.

## 3. The cell, part by part

Frame: v1's (origin at the lift mark on the floor, +X west, +Y up, +Z north, metres). Every bought part's dimension is
a CLASS dimension, an ASSUMPTION until its maker's drawing sets it.

### 3.1 The lift (kept)

The in-ground twin-post lift, its power unit, its pads, load cells, cameras and locks, as in `docs/OTTO-TIRE.md`. Service
rise 0.50 m. One addition to its sequence: after the wheels are on, it lowers the car to the floor and **keeps its pads
touching the sills, unloaded**, while the arms do the final torque. Then the arms clear and the pads go home.

### 3.2 The arms

- **One each side**, a six-axis arm of the 210 kg payload, 2.65 m reach class (source 1: 210 kg, 2,655 mm, 1,090 kg;
  wrist moments 1,360 / 1,360 / 735 N m). Its base stands on the track's carriage. J2 is 0.79 m above the floor.
- **The head hangs under the flange**, as v1's hangs under its tilt axis. The flange's axis is vertical, 0.40 m behind
  the held wheel's outer face and 0.405 m above the spindles' axis. So the head's own weight makes no bending moment at
  the wrist, J6 turns the head about the vertical (toe and steer), and J4 and J5 set camber.
- **A 6-axis force and torque sensor** between the flange and the head. The arm puts a wheel onto its hub by force
  control: it finds the hub's pilot and the studs by feel inside the cameras' reading, and stops on any force it did not
  expect. This is what makes a 0.1 mm class fit possible with a car that stands where it stopped.
- **The nutrunner drives** (5 a head) ride on the arm's forearm casing. The head's lines run in the arm's dress pack.
- **Each arm's controller** stands against the north wall. Safety-rated monitoring limits each arm to its own side of
  the bay, out of the car's body, under 2.9 m, and to a low speed within 0.5 m of the car.

### 3.3 The tracks

- A bought 7th-axis floor track each side, **set in a pit 0.32 m deep so its covers are flush with the floor**. The
  carriage's deck is 0.12 m above the floor. Rack and pinion, 1.5 m/s class (ASSUMPTION), ±0.02 mm class (source 5).
- **Centreline 2.70 m from the drive line.** Working travel −3.57 to +3.57 m. Park at +4.82 m (the exit end). Bed
  about 9.9 m long.
- Telescopic steel covers close the pit both sides of the carriage. A person walks on them. A car never crosses them.
- Each track's energy chain lies in the pit. The floor chain, the 2 rails and the trough of v1 go.

### 3.4 The wheel head (v1's, changed in 5 places)

Kept: the 5 nutrunner spindles on a scroll ring (pitch circle 100 to 130 mm), the cluster's ±40 degree turn to the
nuts, the magnet sockets that keep each nut from hub to hub, the 2 powered grip rollers that hold the tyre below its
centre and turn the wheel to the studs, the grip carriage's slide, the 4 cover cups, the 3D camera, the axis camera and
the light ring.

Changed:
1. **The tilt actuator goes.** The arm sets camber. A flange adapter and the force sensor take its place.
2. **A top finger.** A servo finger swings down onto the tread at the top of the tyre once the wheel is 0.15 m off the
   hub and clear of the wheel arch. With the 2 rollers it is a 3-point hold. The arm may move fast only with the finger
   closed and its force read. v1 held a wheel by its weight on 2 rollers, which is right for a mast that never tilts and
   wrong for an arm.
3. **A tyre-valve radio reader** (a low-frequency trigger and a 315 / 433 MHz receiver). It reads each wheel's pressure
   sensor: its id and its pressure. A new wheel that is not at the car's pressure is not fitted.
4. **A brake camera view.** With the wheel off, the 3D camera photographs the brake disc and pads and measures the pad's
   thickness. It costs 2 s a wheel and gives OTTO-Q a measured brake wear, which today it estimates.
5. **Seat torque and final torque are 2 programs** (section 5).

Class mass 118 kg (v1's 110 kg, less the tilt actuator, plus the finger, the sensor and the adapter).

### 3.5 The wheel wall (new)

One on each side wall, centred on the lift mark, 6.44 m long, 0.40 m deep, 1.95 m high.

- **7 columns x 2 tiers = 14 cells a side, 28 a bay.** Column pitch 0.92 m. A wheel stands upright with its outer face
  to the bay, as it will stand on the car. The widest tyre's outer face is 3.81 m from the drive line.
- **Each cell**: 2 cradle bars at 30 degrees each side of the tyre's lowest point (the head's rollers close at 60
  degrees, between and outside them), a rubber back stop, a 3 degree lean to the wall, a sensor that sees a wheel, and a
  light bar on its front edge. Blue is a new wheel, amber a used one, white empty, red held for a person.
- **Tier 1 (tyres 0.08 m off the floor) is the people's tier.** A person rolls a new wheel up a 0.08 m ramp into any
  white cell and rolls a used wheel out of any amber cell. Nobody lifts a wheel.
- **Tier 2 (tyres from 0.93 m) is the arm's tier.** Between cars the arm reads each wheel a person brought (the tyre's
  size and date code from its sidewall, the pressure sensor's id and pressure, the rim's face for damage, the tread's
  depth), and moves it up. It moves used wheels down. So a wall holds 6 new wheels up high (7 cells less the park
  cell) with used wheels and wheels just brought at floor level, and the arm, not a person, knows which wheel is where.
- **One tier-2 cell a side is the rotation's park**: the front wheel waits there while the rear wheel moves forward.
- **Every wheel has a record**: owner, car model, position, tyre, date code, sensor id, tread, pressure, the cell it
  stands in. A wheel belongs to its car's owner (otto-q-core rule 14). The arm fits a wheel only to a car of that owner
  and model.
- **A third tier was studied and is not taken.** The arm reaches it nearly straight up with its full load, 0.08 m
  inside its working band (section 4). More storage is a longer wall or a wheel room, not a higher one.

### 3.6 The tool station (new, replaces the socket rack and the cover nests)

A stand at the south end of each wall: the 2 socket rings of v1's socket rack (the 21 mm set's home and the 17 mm set),
2 cover nests (a rotation has 2 covers off at once on a side, v1's one nest forced an extra cover move), a torque
check post (a calibrated transducer the head runs each spindle against once a day), and a tray for a nut the head
rejects.

### 3.7 Cabinets and services

The bay cabinet and the lift's power unit stay on the north wall. The 2 arm controllers stand beside them. The portal
cabinet goes. The bay's 480 V feed from TX-AUX, its 6 AWG conductors and its 50 A breaker are expected to stay: 2 arms
of this class draw about 2.5 kVA each on average (class figure, ASSUMPTION), less than the portal's drives. The load
calculation, the one-line, the cable schedule and the conduit fills are redone from the chosen parts in the CAD stage.

## 4. Does it fit: the measured study

`python3 cad/studies/tire_cell_v2.py`, run 2026-12-03, on the bay as the site plan builds it (the narrower half-bay,
4.211 m from the drive line to the wall) and all 6 fleet cars.

| Check | Result |
|---|---|
| Each arm reaches both its wheels on every fleet car, on the lift | yes, standing square to the wheel (carriage within 0.02 m of the axle), wrist 1.20 to 1.30 m from J2 |
| The same wheels with the car on the floor (final torque) | yes, 1.03 to 1.14 m |
| Every one of the 14 wall cells | yes, from 0.37 to 1.09 m along the track, turned to the wall |
| Worst margin inside the arm's working band (0.90 to 2.14 m), over all 38 targets | 0.60 m |
| The arm's rear swing to the stored wheels, anywhere on the track | 0.31 m clear |
| Walkway between the widest car and the track's edge | 1.15 m |
| A car driving through, to the parked arm's base | 1.25 m each side of a 2.00 m car |
| Load at the wrist | 158 kg of 210 kg (75 %) |
| Bending moment at the wrist, heaviest wheel, with one spindle at 175 N m | 383 N m of 1,360 N m (28 %) |
| A third tier | 0.08 m margin: not taken |

The track could lie anywhere from 2.50 to 2.95 m from the drive line. 2.70 m splits the rear swing's clearance and the
walkway.

**What this study does not show.** It is a reach study on the wrist's centre, not a clash check. It does not test the
arm's elbow and forearm against the car's body, mirrors and open wheel arches, the head against each model's arch with
the top finger, the joint limits along each move, or the arm's rated inertia with a 40 kg wheel 0.53 m off the wrist's
axis. Those are the CAD stage's clash check and the chosen arm's load diagram. The base's rear swing (0.80 m) and the
wheel's mass (40 kg) are class figures.

## 5. The program

Per-model, made by rule from the car's facts, as v1's is (`tireProgram.ts`, `WHEEL_FACTS`).

**Before the car is lifted.** OTTO-Q has told the bay the car's model, owner, job and each wheel's sensor id. The car
must report: parked, steering straight and held, and its jack mode on if it has air suspension (source 4; the Lucid
Gravity's is ASSUMED to need it). The bay refuses a car that has not.

**Replacement, each side at once, front wheel then rear:**

1. The lift's pads find the lift points and raise the car 0.50 m onto the locks.
2. The arm comes abeam the wheel. The 3D camera reads the wheel's centre, its axis (camber, toe, steer), the nuts and
   their depth. The arm squares the head to that axis.
3. Cover off (cups), to a nest at the tool station on the way to the wall.
4. Rollers close on the tyre. Sockets onto the nuts. Each nut is broken loose in turn, then all 5 run off into their
   sockets. Each spindle records torque and angle.
5. The wheel comes straight off along its own axis. At 0.15 m the top finger closes. The camera photographs the hub's
   face, the studs and the brake.
6. The arm folds, the carriage runs, and the arm sets the used wheel in a tier-1 cell. The cell's light turns amber.
7. It takes the new wheel for that position from tier 2, checks its sensor id and pressure, and returns.
8. The camera finds the studs. The rollers turn the wheel to them. The arm seats the wheel on the hub's pilot by force
   control. The finger opens as the bore reaches the pilot.
9. All 5 nuts run down, then each is tightened in star order to the **seat torque** (30 % of the car's torque,
   ASSUMPTION) against the rollers' hold on the tyre.
10. After both axles: the lift lowers the car onto its wheels. Each arm goes to each of its wheels again, sockets only,
    and tightens each nut in star order to the **final torque**, then checks each by angle. Covers on.
11. The arms fold and park. The pads go home. The bay tells OTTO-Q the 4 new sensor ids, each nut's torque record, the
    old tyres' tread and the brake readings. The car may leave.

**Rotation** is the same with no trip to tier 2: the front wheel waits in the park cell, the rear wheel goes to the
front hub, the parked wheel goes to the rear hub. Each wheel keeps its own cover. The bay reports each sensor id's new
position.

**Time.** Estimated 6 to 7 minutes for 4 wheels (ASSUMPTION: about 100 s a wheel, 2 arms at once, 55 s of lift, 40 s
of final torque). It is inside OTTO-Q's 12-minute seat. The real figure is the program's, once it is written and
played.

## 6. Safety

- The bay is a robot cell to ISO 10218-2 with safety functions at PL d, category 3, as v1: 2 floor scanners, the 2 door
  interlocks, emergency stops at each door, each wall and the cabinet.
- A person in the bay stops both arms and both tracks (safe torque off, brakes on). A held wheel stays held: the
  rollers' screw and the finger's gear are self-locking with no power.
- Each arm's safety-rated position monitoring is the second barrier: it cannot enter the car's body, cross the drive
  line, or pass the wall's plane, whatever its program says.
- **Load mode**: both arms parked at the exit end and held by their safe stop, the tracks locked. Only then do the
  tier-1 lights invite a person to bring or take wheels. A technician's work on a lifted car uses the same mode.
- The lift's rules stand: the arms start only with all 4 locks in and the 4 pad loads agreeing with the car's weight.
- A wheel is never released unless the cell's sensor or the hub's seat force confirms where it is.

## 7. What gets rebuilt, in order

Nothing below starts until the questions in section 8 are answered.

1. **Spec** (`src/lib/ottoTire`): `tireSpec.ts` (arms, tracks, wall, tool station; the portal, trolley, slew, Z, tilt,
   racks and nests go), a new arm kinematics and IK module, `tireProgram.ts` (the program in section 5, with seat and
   final torque), `tireSession.ts`, `tireGate.ts`, `structurePlan.tireBaySolids`, `siteService.ts`.
2. **CAD** (`cad/otto_cad/robots/tire_bay.py`): the arms and tracks as bought machines with true joints, the head's 5
   changes, the wheel wall and tool station to the last screw, the pits and covers, the wheels themselves as parts (in
   cells, on heads), the dress packs, the cable schedule, conduit fills, the one-line.
3. **Checks**: `cadSpec` and `cadPoses` rewritten, `cad/build.py tire_bay`, `cad/clash.py tire_bay --baseline` at every
   step of both jobs for all 6 cars, `cad/line_ends.py`, and the twin's tests (`cad`, `cadYard`, `cadDetail`,
   `cadFlex`, `cadCables`, `cadEnds`, `tireProgram`, `tireSession`, `tireGate`, `structurePlan`, `siteService`).
4. **The yard and the plan**: wheels drawn in the wall with their lights, on the heads, off the car's hubs. The 2D plan
   draws the arms, tracks and walls. A demo run shows a rotation and a replacement end to end.
5. **Facts and cockpits**: `robot-facts.json` rewritten and copied to OTTO-PULSE and OrchestrAV. The Robotics tab's
   cycle and steps.
6. **Website** (`OTTOYARD-SITE`): a new `tire-whole.webp` from the new CAD, the OTTO-TIRE card's text and alt text, the
   claims file's line and source.
7. **Engine** (otto-q-core, small): the wall's stock as a fact OTTO-Q reads before it seats a replacement (a car is not
   seated for a set the wall does not hold), and the bay's report (sensor ids, torque record, tread, brake reading) on
   the service's record. Each is its own migration, after the machine is drawn.

## 8. Questions for Chase

1. **Whole wheels, or tyres on rims?** This design swaps whole wheels (a tyre already fitted and balanced on a rim), as
   v1 did. So each owner needs spare rims at the depot, and used wheels leave for a tire shop that fits new tyres and
   returns them. The other way is a tire-changing and balancing machine at the depot, which is a second machine and a
   second design. I recommend whole wheels now and the tire room as its own later project.
2. **28 cells a bay** : 12 new wheels ready up high (3 cars' sets), 14 floor cells for used wheels and wheels just brought,
   2 park cells. Enough for now? More means a longer wall or a wheel room beside the bays.
3. **Tracks in the floor** (a 0.32 m pit each side, flush covers) or on the floor (no pit, a 0.35 m step each side of
   the car)? I recommend in the floor: the lift is already in the ground, and a technician walks to the car on a flat
   floor.
4. **Bought arms drawn as bought machines** (our own head, wall, station and cell to the last screw)? Or do you want the
   arm itself designed to the last screw, as the charge arm is? I recommend bought: an arm of this size is not where our
   design effort is worth most.

## 9. Assumptions

- Every arm and track dimension, mass, moment and speed is a class figure until a maker's drawing replaces it.
- The heaviest wheel is 40 kg. A Model Y 19 in wheel is about 13.4 kg bare (source 6); the fleet's largest wheels are
  not sourced.
- The seat torque (30 %), each step's time, and the arms' average draw.
- Each car reports "parked, steering held, jack mode" to OTTO-Q before the lift moves. No such report exists in the
  twin's vehicle facts yet.
- Final torque on the floor is read from Tesla's manual for the Model Y. Each other model's order comes from its
  maker's service data, as its wheel facts do.

## 10. Sources (read through a web search on 2026-12-03)

1. A 210 kg, 2,655 mm six-axis arm, 1,090 kg, wrist moments: [FANUC America, R-2000iC/210F](https://www.fanucamerica.com/products/robot/r-2000ic-210f). Other listings give 1,370 kg for the same arm ([robots.com](https://www.robots.com/robots/fanuc-r-2000ic-210f)): the maker's drawing settles it.
2. Robot arms with 3D vision that take wheels off a parked car in tire shops, 4 tyres in under 25 minutes with the tyre fitted on a separate changer by a person: [Photonics, vision-guided robot changes tires](https://www.photonics.com/Articles/Vision-Guided_Robot_Efficiently_Changes_Tires/a69007), [Fox News](https://www.foxnews.com/auto/ai-powered-robotire-change-tires-twice-fast-human).
3. A robot head that grips the tyre and carries the nutrunners, finds the hub and phases the wheel to the studs, in car assembly: [US 4,942,659](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/4942659), [US 4,909,105](https://patents.google.com/patent/US4909105), [US 5,277,085](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/5277085).
4. Model Y: the car is lowered, then the nuts are tightened to 175 N m in a star pattern; jack mode before lifting a car with air suspension; pressure sensor ids relearned after a swap: [Tesla Model Y service manual](https://service.tesla.com/docs/ModelY/ServiceManual/en-us/GUID-0B862D15-7178-4435-AEF2-0B40B8BEE686.html), [Model S, wheel assembly](https://service.tesla.com/docs/ModelS/ServiceManual/Palladium/en-us/GUID-3D4D2E8A-C929-4933-9E63-E72DAF9F5418.html), [Model Y 2025, pressure sensors](https://service.tesla.com/docs/ModelY/ServiceManual/2025/en-us/GUID-DA8D48A7-B174-4658-9FD6-B98E10E1949F.html).
5. A floor track for robots, ±0.02 mm: [Güdel TrackMotion Floor](https://www.gudel.com/products/linear-tracks-for-robots/tmf). Its rating for this arm is not confirmed.
6. A Model Y 19 in wheel, 29.6 lb bare: [Tesla Motors Club listing](https://teslamotorsclub.com/tmc/threads/19-tesla-gemini-wheels-for-sale.244894/). Two guides give 38 to 39 lb for the same wheel: unsettled.

## 11. Service mix, wheel supply and side-to-side rotation (added 2026-12-04)

Chase asked three things on 2026-12-04: is the work mostly rotations with a few replacements; how do we supply wheels
when we cannot mount a tyre on a rim and cannot stock every model; and can a wheel go from one side of the car to the
other with no person. This section is the answer. It also answers question 1 of section 8: **the cell handles whole
wheels only** (tyre on rim, balanced, with its pressure sensor).

### 11.1 One motion, three jobs

The arm does one thing: wheel off the hub to a cell, wheel from a cell to the hub. A replacement, a same-side rotation
and a side swap are that motion with a different source and destination. So the service mix does not change the
machine. It changes only how many cells hold new wheels and how many stay empty.

### 11.2 The mix

| Job | Rate at 116 cars | Basis |
|---|---|---|
| Rotation, calendar | 1.27 a day | the engine's quarter (2,190 h), docs/OTTO-TIRE.md |
| Rotation, by the maker's distance | 1.9 to 3.7 a day | Tesla's 6,250 miles, at 100 to 200 miles a car a day (ASSUMPTION) |
| Replacement, a set of four | 0.4 to 0.8 a day | a 30,000 mile set (ASSUMPTION) at the same 100 to 200 miles a day |

No source gives a robotaxi's daily distance or its tyre life (searched 2026-12-04; the only figure found is Waymo's
2018 fleet total). The two distance rows are therefore arithmetic on assumptions, not findings. What they show: rotations
are the larger count, but a replacement is not rare. Expect about 1 replacement for each 2 to 5 rotations.

Two things follow.

- **Rotate on the tread, not on the calendar.** Tesla's own trigger is a tread difference of 1.5 mm or 6,250 miles,
  whichever is first. The head's 3D camera measures tread on each bay visit. A drive-over tread scanner at the gate
  (a bought item; not yet sourced) would measure each car each day. Then a car comes to the bay when its tread says so.
- **The count is Chase's.** Rule 15 bounds the service bays at 2 to 3 cars a day. Rotation by the maker's distance could
  exceed that alone. The calendar quarter stays until Chase decides.

### 11.3 Which rotation each car can have

| Fitment | Rotation the industry permits | Needs a side transfer |
|---|---|---|
| Same size on both axles, any tread | front to rear, same side | no |
| Different sizes front and rear (staggered), non-directional tread | left to right, same axle | **yes** |
| Staggered and directional | none without taking the tyre off the rim | no rotation; replace by axle |

In this fleet the Lucid Gravity is staggered (20/21, 21/22 or 22/23 in). Our specs hold one tyre size for each other
car, so they are treated as same-size (ASSUMPTION; each owner's fitment sheet settles it). Tesla's Model Y service
procedure appears to specify a left-to-right swap for non-directional tyres. That was read in the Spanish text only; the
English wording is not verified. If it holds, Tesla cars need the side transfer too.

**A car that cannot be rotated is not a problem.** It gets its tyres replaced by axle (a pair) when the tread reaches
the limit. Rotation saves the owner tyre cost; it is not a safety need. So a side transfer is an addition, not a gate.

### 11.4 The side transfer: a geometry problem, not a training problem

Nothing in a side swap needs a learned skill. The cameras find the wheel, the arm moves in position control, and the
force sensor guides the wheel onto the hub, as in every other job. The difficulty is physical:

1. The two arms are on opposite sides of the car, 5.4 m apart. The car is between them.
2. The head holds a wheel by its outer face. A wheel that changes sides must also turn 180 degrees about the vertical
   axis, because the outer face points away from the car on each side.

One simple machine solves both: a **turn stand**. It is a turntable on the bay's centre line, 3.6 m from the lift's
centre, with 2 cradles back to back. Its program for one axle:

1. Each arm removes its wheel and puts it in the cradle on its side, outer face toward the arm. The 2 arms work at the
   same time.
2. The table turns 180 degrees (1 motor, 1 axis).
3. Each arm takes the wheel that now faces it and fits it. That wheel came from the other side, and its outer face
   points the correct way.

Measured with `cad/studies/tire_cell_v2.py` (same arm, same track at X = 2.70 m, wheel face at X = 0.35 m):

| Stand position from the lift centre | Wheel centre height | Margin inside the arm's working band |
|---|---|---|
| 3.2 m | 0.55 m / 0.90 m | 0.46 m / 0.34 m |
| 3.6 m | 0.55 m / 0.90 m | 0.46 m / 0.34 m |
| 4.0 m | 0.55 m / 0.90 m | 0.41 m / 0.30 m |

The longest car's end (Lucid Gravity) is 2.61 m from the lift centre, so a stand at 3.6 m is 1.0 m clear of it. This is
a wrist-centre reach study, not a clash check. The stand is on the car's path at one end of the bay, so it goes at the
end the car does not drive through, or it lowers flush into the floor.

A direct hand-over from arm to arm was rejected: both heads need the same face of the wheel. A wheel carrier that drives
around the car was rejected: it is a second mobile machine for a job one motor does.

### 11.5 Wheel supply with no tyre mounting on site

- **The owner's wheels, the owner's specification.** A wheel is its owner's property (rule 14). The owner or its tyre
  supplier mounts and balances the tyre and fits the sensor off site. OTTO stores, fits and returns wheels.
- **Order from the measured tread, for a named car.** Each tread measurement gives each car's wear rate, so the day its
  tread reaches 3.0 mm is known weeks ahead. A set is ordered for that car and arrives a few days before. The wall never
  holds stock "for a model"; it holds sets for cars that are due.
- **The wall is large enough.** 12 new-wheel cells a bay is 3 sets. At 0.4 to 0.8 replacements a day that is 4 to 7 days
  of work.
- **Rims circulate.** The worn wheel leaves by the lower tier, gets a new tyre off site and comes back as a future set.
  Each owner needs spare rims for each model: (sets replaced a day) x (days at the tyre shop). At 0.8 a day and 4 days
  (ASSUMPTION) that is about 3 sets across the whole depot, not a set for each car.
- **If no set is on site,** rule 9 applies: the car does not leave with a tyre under the limit. It waits in parking. The
  forecast exists so that this does not occur.

### 11.6 Recommendation

1. **Stage 1 (build now):** whole wheels only; replacement by set or by axle; front-to-rear rotation on the same side.
   No transfer hardware. This serves each same-size car completely and keeps each staggered car safe.
2. **Stage 2 (add when an owner's manual requires it):** the turn stand, for left-to-right rotation. The floor recess
   and the cable duct for it are put in at stage 1 so that it is a bolt-in addition.
3. **Not built:** tyre mounting, a per-model wheel stock, a mobile wheel carrier, a learned hand-over.

### 11.7 Sources (web search, 2026-12-04)

- Tesla Model Y rotation interval (6,250 miles / 10,000 km, or a tread difference of 2/32 in / 1.5 mm) and the
  procedure's pattern: https://service.tesla.com/docs/ModelY/ServiceManual/2025/en-us/GUID-5C853B76-71A4-4D7D-A7EC-8002D1B51EE4.html
  (pattern read in the es-es version of the same page; English wording not verified) and
  https://www.tesla.com/OWNERSMANUAL/modely/en_cl/GUID-94F63B13-EA2C-45D9-83AB-5DCA6295D587.html
- Lucid Gravity staggered sizes and the manual's warning on different front and rear sizes (owner forum quoting the
  manual; not read in the manual itself): https://lucidowners.com/threads/changing-wheel-size.16997/latest ,
  https://lucidmotors.com/media/document/Lucid-Gravity-Owners-Manual_en-US.pdf
- Rotation patterns by fitment: https://tirerack.com/tires/tiretech/techpage.jsp?techid=229 (same-size directional:
  front to rear; directional with different sizes: dismount), https://www.discounttire.com/learn/tire-rotations
  (staggered: side to side only, if not directional),
  https://www.bridgestoneamericas.com/en/company/safety/maintaining-tires/tire-rotation
- Waymo's 2018 fleet distance (25,000 miles a day across about 600 cars; too old to use):
  https://techcrunch.com/2018/07/20/waymos-autonomous-vehicles-are-driving-25000-miles-every-day

## 12. What is built (2026-12-03, evening CT)

### 12.1 The files

| | |
|---|---|
| Numbers | `src/lib/ottoTire/tireCellSpec.ts` (arm, track, hanger, finger, wall, tool station, recess, cabinets) |
| Arm kinematics | `src/lib/ottoTire/tireArm.ts`: forward and inverse kinematics of the 6-axis arm, elbow up |
| Program | `src/lib/ottoTire/tireCellProgram.ts`: the replacement and the same-side rotation for each of the 6 fleet cars, the daily torque check, every wall cell |
| CAD | `cad/otto_cad/robots/tire_cell.py`, drawn from `cad/spec/robots.json` (written from the numbers above) |
| Outputs | `public/cad/tire_cell.glb`, `.near.glb`, `.depot.glb`, `.step.zip`, `.bom.json`, `.bom.csv`, `.cables.csv`, `.clash.json` |
| Where to see it | the twin's Robotics tab: "OTTO-TIRE v2" in the machine picker, with its poses and both programs' steps |

The checks it passes are listed in the pull request, with their counts as run.

### 12.2 What changed from the proposal while building, and why

Each of these came out of drawing the parts and running the clash check at every step of both jobs.

1. **Track.** Travel is 4.00 m each way from the lift mark (proposed: the bay's length). The carriage waits at 3.20 m
   north for a car. The pit is 9.50 m long, 1.00 m wide and 0.33 m deep, with size-45 rails 0.80 m apart.
2. **The carriage stands 1.20 m south of what it works at**, car wheel, wall cell or tool. The arm then reaches the car
   and the wall from one place, and J1 turns between about 40 and 120 degrees, never through its 180.
3. **Wheel wall.** The upper tier's lowest tyre point is 1.00 m (0.07 m over the largest floor-tier tyre). The cradle is
   v1's frame with its rails across the wall, because bars along the wall met the head's rollers. The rubbing strip is
   4 mm. There is no top rail.
4. **Final torque is in the air, not on the floor.** The head holds the wheel while it tightens, so the tightening
   torque goes round inside the head and the wheel and the hub does not turn. Section 2's table row and section 5's
   "final torque with the car on the floor" are not what is built. The seat pass (30 %, `SEAT_SHARE`) and the full pass, both in a
   star order, are.
5. **No brake-camera step.** The proposal's brake reading is not in the program.
6. **A daily torque check.** A third ring on the tool station holds 5 torque sensors. Each spindle tightens against one
   once a day, and a spindle that reads out is not used.
7. **2 cover nests a side**, so in a rotation each axle's cover has its own.
8. **Tool station.** It stands at 4.40 m north. Its nests are 0.70 m each side of the socket post. The 3 rings are
   0.62 m apart (0.45, 1.07, 1.69 m), and the post stands beside the rings. The first layouts (0.37 to 0.42 m apart,
   post behind) put the head's top finger into the ring above and the head's grip into the ring below.
9. **Top finger.** Open, its pad is 0.43 m over the head's axis; it closes to 0.34 m for the smallest tyre. The pad
   is 0.09 m long (first drawn 0.20 m): at 0.20 m it reached 0.10 m past the inner face of the fleet's narrowest tyre,
   into the car's wheel arch. The yard's fit check found it (section 12.5).
10. **Both arm controllers stand east of the exit door**, the bay cabinet and the lift's power unit west of it.

### 12.3 What is drawn as a bought machine

The arm (6 links as their envelopes, true joints and limits of its class), its controller, the track's rails and
bearings, the cable chains, the torque sensors, the force sensor and the scanners. Every class figure is an ASSUMPTION
until a maker's drawing replaces it (`cad/SOURCES.md`, "OTTO-TIRE v2"). One is marked in the model itself: the cable
chain's upper run on a 8 m travel needs a guide trough whose design is "to confirm".

### 12.4 Not built yet (in order)

1. ~~Wheels drawn in the yard.~~ Built 2026-12-04, section 12.6.
2. ~~A session that ends early.~~ The arms go home and the lift lowers in 12 s from any step, and every pose on the
   way is inside each arm's reach (tested). A wheel off the hub is put back first: built 2026-12-06, section 12.10.
3. **The website image and text** (`OTTOYARD-SITE`) and the two cockpits' copy of the facts file.
4. **The engine** (otto-q-core): the wall's stock as a fact OTTO-Q reads before it seats a replacement, and the bay's
   record on the service. **Built 2026-12-04, section 12.7.** The tire jobs' rules (rotation and worn-set replacement,
   `0842`) do not change. The twin's snapshot carries the walls and the yard draws them: **built 2026-12-04, section
   12.8.**
5. **Stage 2's turn stand** itself: only its recess, cover and duct are drawn.

### 12.5 The yard switch (2026-12-04)

| | |
|---|---|
| Live session | `src/lib/ottoTire/tireSession.ts` plays `tireCellProgram` on the car a service bay holds |
| 3D | `TireBay.tsx`, `DepotScene3D.tsx` draw `tire_cell` in both service bays |
| 2D plan | `src/components/canvas/TireCell2D.tsx`: tracks, arms (moving), wheel walls, tool stations, cabinets |
| Plan solids | `structurePlan.tireBaySolids` from `tireCellSpec.PLAN` |
| Fit checks | `cadYard.test.ts`: bay walls, drive-through, and the arm against the car at every wheel |
| Feed | `siteService.ts` |
| Machine key | `tire_cell` everywhere in the twin. A cockpit link with `robot=tire_bay` opens it. The cockpit facts file keeps the key `tire_bay` |

**The fit of the arm at the car, measured for each of the 6 fleet cars at each wheel:** arm links 0.514 m clear of the
body at the least; the wrist 0.070 m; the head 0.010 m inside the wheel arch's opening at the least. The rollers pass
0.065 m behind the tyre's inner face below the rim (the limit in the test is 0.10 m; the first machine's rollers did
the same).

**The feed.** Loads: 2 arm controllers at 8 kVA each, 2 heads (0.9 kW of small drives and 5 nutrunners of 1.0 kW each,
one head tightening at a time), the lift's power unit and the bay cabinet. Design current 47.5 A on a 60 A breaker,
3 x 6 AWG copper, 73.0 m and 81.8 m to the two bays, voltage drop 2.01 % and 2.26 %, fault current 2.87 kA and 2.56 kA
at the bay against a 10 kA rating. Each arm controller has a 30 A feeder in 10 AWG; each head a 15 A feeder in
4G2.5 mm2. The 8 kVA and the nutrunner power are class figures (ASSUMPTION, `cad/SOURCES.md`).

**CAD as built after the switch:** 1,824 parts; 381 poses with 0 clashes and 0 floating parts; 24 rigid lines with 0
open ends.

### 12.6 Wheels drawn in the yard (2026-12-04)

The yard now shows where every wheel of a tire job is: on its hub, on an arm's head, or in a cell of the wheel wall.

| | |
|---|---|
| Where each wheel is | `tireCellProgram.ts`: each step carries a `WheelBook` (the wheel on the head, the wheel on each hub, the wheel in each cell). It changes at 4 moments: the head pulls a wheel off its hub, opens its fingers in a cell, lifts a wheel out of a cell, and the first nuts go in |
| The wheel's position | `src/lib/ottoTire/tireWheels.ts`: `wheelPlaces(vehicle, book, state, rise)` in the bay's frame |
| Live session | `tireSession.tireWheelsOf` (the loose wheels) and `carWheelsOf` (the car's wheels: how far they hang, which axle is bare) |
| The car's wheels | `yardLod.ts` bakes one wheel of each fleet model as its own part; `fleetYard.ts` draws it 4 times a car. A model is now at most 16 draw calls (was 15) |
| 3D | `TireBay.tsx` `BayWheels`: the wall's stock and the job's loose wheels, each drawn with the car's own model's wheel |
| 2D plan | `TireCell2D.tsx`: a rectangle for each wheel in the wall or on a head |
| Lift | `liftStore` carries the car's wheel state with its rise; `Vehicle3D.tsx` gives it to `writeModelCar` |

**The program now works where the car stands.** The yard puts the middle of a car's BODY on the bay's lift mark. The
first program put the middle of the WHEELBASE there. The two differ by 0 to 0.095 m for the 6 fleet cars, so an arm
would have gone to a place up to 0.095 m from the hub. `tireProgram.tireVehicle` now puts each axle where the yard's
car has it (`off = length/2 - frontAxle - wheelbase/2`). `poses.json` was written again; the parts did not change, so
the CAD was not built again. Clash check on the moved poses: 381 poses, 0 clashes, 0 floating parts; 24 rigid lines,
0 open ends. Each travel is a little shorter or longer, so 4 steps changed from 4 s to 3 s and a rotation is about
8.3 min (was 8.4).

**Tests** (`tireWheels.test.ts`, 6 cars x 2 jobs): at every change of the book the wheel is in the same place before
and after (less than 0.001 mm), so no wheel jumps; no wheel is lost or drawn twice; a replacement ends with the 2 new
wheels on each side's hubs and the 2 old ones in the floor tier; a rotation ends with front and rear exchanged and the
wall as it was; a carried wheel is above the floor and between the car and the wall's frame.

**What is a stand-in, and the limits:**

- **The wall's stock was a stand-in until 12.8** (it still is while the twin says nothing of the walls). When this
  was written OTTO-Q had no record of what a wall holds (12.4 item 4). The yard draws 6 wheels
  of one model (the Model Y's) in the upper tier of each wall. In a replacement the 2 columns the job takes from show
  the job's own new wheels. After the job the wall is drawn full again and the old wheels are gone: nothing models who
  takes them away or brings new ones.
- At the start of a replacement, 2 stock wheels change to the car's model in one frame.
- ~~When a seat ends before the program does, the car is drawn with 4 wheels at once (12.4 item 2).~~ Fixed 2026-12-06, section 12.10.
- A car with no fleet model keeps its wheels, and no loose wheel is drawn for it.
- The carried wheel is not a part in the CAD clash check. The test holds it above the floor and in front of the wall's
  frame; it does not measure it against the lift's arms or the car's body on the way.
- The 2D plan does not draw the wheels on the hubs.
- A wheel on the lift hangs 0.06 m (`WHEEL_DROOP`, an ASSUMPTION for suspension droop, not a figure of any car).


### 12.7 The wall's stock in the engine (2026-12-04)

Built in otto-q-core by migrations `0862` and `0863` (applied 4:19 PM and 4:27 PM CT), checked on two demo runs
(`db/checks/0503` there). It is 12.4 item 4.

- **The walls.** `public.ottoq_wheel_walls`: one row for each service bay with wheel walls. The twin depot's 2 bays
  hold 3 new sets (upper tier, 12 wheels; one column a side stays free as the waiting cell of a rotation) and 3 worn
  sets (floor tier) each.
- **The sets.** `public.ottoq_wheel_sets`: a set of 4 wheels for a named car and its owner. A new set is ordered, on
  site, in a wall, then fitted. The 4 wheels that come off are a worn set in the same bay until a person collects them.
- **Order from the tread.** A set is ordered when a car's tread is under 3.5 mm (ASSUMPTION; due is under 3.0 mm). A
  car that starts a run due has its set on site, in a wall. No supplier lead time and no wear rate are modeled.
- **The gate.** A car whose replacement is due is sent to a service bay only when its own set is in a wall, and to the
  bay whose wall holds it (3.5: an arm reaches only its own bay's walls). Until then it waits in parking and does not
  leave. The planner's hold ahead follows the same rule.
- **The record.** The set's row has the wall it came from, the bay the car stood in and the time it was fitted.
- **On the runs.** A car whose set was held back waited 18 sim-minutes with a bay free, and was sent to its wall's bay
  one tick after the set arrived; 12 minutes later the set read fitted and a worn set was in that bay's floor tier.
- **A cost seen on the second run (open).** A car waited about 44 sim-minutes for the bay whose wall held its set,
  with the other bay free: a car with no tire job had been seated in the bay it needed. The engine does not yet seat
  such a car in the other bay.

**The yard reads it:** section 12.8.

### 12.8 The yard reads the wall's real stock (2026-12-04, evening CT)

Built in otto-q-core by migration `0864` (applied 7:46 PM CT; `db/checks/0504` there) and here in
`src/lib/ottoTire/wheelWall.ts`, the motion driver and `TireBay.tsx`.

- **Each set has a cell.** In the engine a set that enters a wall takes the lowest free SET CELL of its kind (0, 1, 2;
  new sets in the upper tier, worn sets in the floor tier) and keeps it while it stays. So when a set leaves, the sets
  that stay do not move.
- **The snapshot says it.** `wheel_walls`: for each service bay, how many set cells each tier has and the sets in them,
  each with its car and its cell. Only sets in a wall: a set on order or on site is in no wall.
- **Where a set cell is.** 2 wheel columns in each side wall, the front wheel's and the rear wheel's: cell 0 is
  columns 4 and 2 (the default plan's), cell 1 is 5 and 3, cell 2 is 1 and 0. Column 6 stays the waiting cell.
- **Each set is drawn as its own car's wheels.** A set for a Zoox car shows that car's wheel. A car the yard has no
  model for shows the Model Y's.
- **The job takes the car's own set.** The program's plan (`planFor`) takes the new wheels from the cell of the car's
  set, and puts the wheels that come off in the floor tier's lowest free cell. That is the cell the engine gives the
  worn set when the job is done, so the wheels are in the same place before and after the snapshot names them.
  The plan is fixed when the program starts.
- **No wheel twice.** While a replacement plays, the car's set is the job's to draw and is not drawn as stock. When
  the program has run to its end the new wheels are on the car; the worn set stands where the job left it.
- **Not said is not empty.** With no `wheel_walls` in the snapshot (an older engine, or no run) the yard draws the
  stand-in of 12.6. A wall the engine names with no set is drawn empty.

**Tested** (`wheelWall.test.ts`): the 3 set cells are disjoint pairs of the 6 stock columns; a set keeps its place when
another leaves; from every set cell to every set cell, for all 6 cars, no wheel is lost, doubled or jumps, every joint
is inside its limits and the track inside its travel; a session plays the plan it started with.

**On a live run** (`9948d286`, 2026-12-04, 7:52 PM to 8:15 PM CT; `docs/pr-shots/otto-tire-wall/`): the page read the
same sets in the same cells as the engine at each of 3 readings. With 2 sets in each bay's walls it drew 4 wheels a
side in each bay (`bay1-two-sets.jpg`, `bay2-two-sets.jpg`). OTTO-Q then seated the car that was due in the bay whose
wall held its set (cell 0). After the fitting the page drew the worn wheels in the floor tier's cell 0 and the other
set where it was, in cell 1 (`bay1-after-fitting.jpg`). `scripts/liveWheelWallShots.mjs` takes these.

**Limits:**

- **The replacement itself was not filmed on that live run.** It was filmed the next day: see 12.9.
- The clash check against the CAD (the arms against the car and the bay, `cadYard.test.ts`) was run for the default
  cells only. For the other cells the joints and the track are checked, the solids are not.
- With the floor tier full the engine records the oldest worn set as collected. The yard does not know which that is
  and puts the job's old wheels in cell 0. Not seen on a run.
- A page that opens in the few seconds between the end of the program and the engine's fitting draws the car's set
  in the wall again until the next snapshot.
- The 2D plan and the Robotics tab play the default cells: they show the machine, not a run's stock.


### 12.9 A replacement filmed in the yard on a live run (2026-12-05)

`scripts/liveTireJobFilm.mjs` opens the yard on a run, waits until a service bay's machine is working, then takes a
picture from inside that bay every few seconds until the machine is home, and 3 more. Beside each picture it writes
what the page read: the job, the program second, the plan's wall cells and the wall's stock as OTTO-Q says it.
Pictures and the readings: `docs/pr-shots/otto-tire-film/`.

**The run:** `d18e75f2`, seed 2870610988746508170, started 1:12 PM CT and stopped 2:32 PM CT (sim 11:24 AM CT).
It had 3 replacements and 2 rotations. All 3 replacements were filmed:

| Job | Car | Bay | Seat (sim, UTC) | Set cell | Plan (new, old) | Pictures at work |
|---|---|---|---|---|---|---|
| 1 | Tesla Model Y `b73b5763` | NASH-SVC-02 | 14:00:07 to 14:12:07 | 0 | [4,2], [4,2] | 20, program second 40 to 516 |
| 2 | Waymo Ojai `091fa637` | NASH-SVC-01 | 15:30:39 to 15:42:39 | 0 | [4,2], [4,2] | 23 (12 kept), second 85 to 569 |
| 3 | Zoox `c3333333` | NASH-SVC-01 | 17:11:16 to 17:23:16 | 1 | [5,3], [5,3] | 23, second 44 to 349 |

- **The arms use the cells OTTO-Q names.** Jobs 1 and 2 took a set from cell 0. Job 3's set was in cell 1, and the
  worn cell 0 already held job 2's wheels: the plan took the new wheels from columns 5 and 3 and put the old wheels
  in the floor tier's columns 5 and 3 (`job3-bay1-start.jpg`, `job3-bay1-working.jpg`, `job3-bay1-after.jpg`). This
  is the first plan other than the default seen on a run.
- **Engine and yard agree after each job.** After job 3 the engine has the Zoox's new set fitted (tread 8.0 mm, no
  cell) and its worn set in NASH-SVC-01's floor cell 1, beside job 2's in cell 0. The yard draws 4 worn wheels a side
  in the floor tier and no wheel in the upper tier.
- **Both rotations were filmed too** (a Waymo Ojai in each bay). A rotation takes no wheel from the walls.

**The defect the film found, and the fix.** When the machine went home, the yard drew the car's new set in the wall
again and no worn set in the floor tier, until the next snapshot. A session at home has no model, and the wall's
drawing ignored a finished job that had no model. `wallJobFor` (`wheelWall.ts`) now reads the model of a finished
job's car from the yard; `TireBay.tsx` uses it. Tested in `wheelWall.test.ts`. On this run the first picture after
each job shows the worn set in the floor tier (`job1-bay2-after.jpg`, `job2-bay1-after.jpg`, `job3-bay1-after.jpg`).

**Limits:**

- **The frame rate here.** The yard moves a car at most 0.1 s a frame (`TwinMotionDriver.ts`). Software GL in this
  container draws about 1.7 frames a second, so at 2x playback and above a car in a page that stays open does not
  reach its bay while its seat lasts. Job 2 was played by a page that was open before the seat, at 1x. Jobs 1 and 3
  were played by a page opened after the seat began: it puts the car where OTTO-Q has it and plays the program from
  the seat's elapsed time. A page that stays open at more than 1x on a real graphics card was not seen.
- Each picture is a still, about 25 seconds apart. No video file was made.
- Set cell 2 (columns 1 and 0) and a full floor tier were not seen on a run.
- The clash check against the CAD is still for the default cells only (12.8).

### 12.10 A session that ends early makes the car safe first (2026-12-06)

Before this, when the seat ended while a wheel was off (or the car in the bay changed), the yard sent the arms home
from where they were and lowered the car in 12 s. A car was drawn back on the floor with a hub bare.

**The rule now** (`tireSession.ts`): the machine never goes home with a wheel off a hub or its nuts loose.

- A program has spans in which the car is not secure: from the start of a step that loosens nuts to the end of the
  next step that torques them, and any step in which a hub is bare or a head holds a wheel (`unsecureSpans`). A
  replacement has 2 (one for each axle; on the Waymo Ojai, the longest program, second 126 to 239 and 353 to 466 of 589). A rotation has 1
  (126 to 413 of 563 on the Waymo Ojai), because front and rear wheels are off at the same time.
- If the seat ends inside a span, the machine plays the program to the nearer end of that span (forward when the two
  ends are equally near), at the fastest rate a program may play (2.5x). It plays back to the start when that is
  nearer: the wheel that came off goes back on the same hub. Then it goes home in 12 s as before.
- While it does this the car may not move, the wheels are drawn where the program has them, the wall is drawn as at
  work, and the car's card reads "The arms make the wheels safe before they go back".
- If the seat ends outside a span, nothing changes: home in 12 s.
- The job counts as done only if every hub then carries the wheel the finished program leaves on it. A replacement
  that stopped after the front axle (new wheels in front, old wheels behind) is not marked done.

Tested in `tireSession.test.ts` for all 6 models and both jobs: the number of spans, a whole car just outside each
end of each span, a play back, a play forward that completes the job, and a rotation with a change of car.

**Limits:**

- The yard only. OTTO-Q's seat for a tire job is 12 minutes and the programs take less than 10, so a seat that
  ends early comes from a stopped run, a fault or a page that joins late. No engine rule reads this.
- The longest time to make a car safe is 57 s of sim time for a rotation and 23 s for a replacement (half the
  longest span at 2.5x). A machine that plays back at 2.5x is an assumption; no supplier's recovery time was read.
- After a replacement that stopped between the axles, the yard draws the walls from OTTO-Q's snapshot, which has
  no record of a half-fitted set. That state is not modeled in the engine.
- An emergency stop (power off, arms held where they are) is a different case and is not drawn.
- Not seen on a live run: no run has ended a tire seat early.
