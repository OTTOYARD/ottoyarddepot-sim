# Robotics: the depot's robots as engineering CAD

Chase, 2026-11-07: *"a robotics tab with every robotic feature to be reviewed and built more robustly and accurately
based on current design and CAD inputs ... wash bases, interior, vacuuming, and overhead cleaning, and robotic arm
charging ... if you click the robotics tab in the twin and select the overhead vacuum option, there should be a CAD
breakdown of each microscopic or individual piece going down to each screw"*, and later the same night: *"spend
incredible time designing CAD files for each robotic step."*

There were no CAD files to review: no STEP, STL or drawing in any OTTOYARD repository or in the Drive, and
`otto-q-workspace/OTTOQ_FRONTIER_BUILD_TRACKER.md` records "no commissioned CAD". The "current design" was the
parametric geometry the twin draws its robots from. So this builds the CAD from that geometry: three B-rep assemblies,
designed part by part to the last screw, and a tab that shows them.

## What is where

| | |
|---|---|
| `cad/` | the CAD program (Python, CadQuery 2.8 on OpenCascade 7.9): `otto_cad/std.py` standard parts, `actuator.py` the robot joint, `robots/*.py` the three machines, `build.py` the build, `clash.py` and `otto_cad/check.py` the clash check, `line_ends.py` the line-ends check, `otto_cad/cables.py` the cable schedule. `cad/README.md` says how to run it; `cad/SOURCES.md` lists every external fact and assumption. |
| `cad/spec/robots.json`, `cad/spec/poses.json` | the robots' interface dimensions and the twin's poses for the clash check, written by `src/lib/robotics/cadSpec.ts` and `cadPoses.ts` from the twin's own code |
| `public/cad/` | the outputs: `<robot>.step.zip` (the CAD), `<robot>.glb` (the same assembly for the web), `<robot>.bom.json/.csv` (the bill of materials), `<robot>.clash.json` (the clash report), `manifest.json` |
| `src/lib/robotics/` | `cadSpec.ts` (the spec bridge), `cadModel.ts` (load, pose, explode, isolate, pick), `catalog.ts` (data, words, pose presets and run steps from the twin's code) |
| `src/components/robotics/CadViewer.tsx`, `src/components/tabs/TwinRoboticsTab.tsx` | the 3D view and the tab |
| `public/cad/<robot>.depot.glb`, `src/lib/robotics/cadDepot.ts`, `src/components/canvas/three/cadFleet.ts`, `instancedFleet.ts` | the CAD in the depot's 3D view: the depot model each robot is drawn from, cut into instanced parts and posed from the twin (below, "The CAD in the yard") |
| `src/lib/robotics/cadYard.test.ts`, `cadDepot.test.ts` | the CAD the yard draws, held to the car, the doors, the cabinet and the wash hall, and to the twin's moves |
| `src/lib/robotics/machineFacts.ts`, `public/cad/robot-facts.json` | what each machine is and does, in the words of a depot crew and of a car's owner, for OTTO-PULSE and OrchestrAV (below, "What the two cockpits show") |

## One home for every number

The CAD never types a link length, a mount height, a joint offset, a brush radius or a car dimension. It reads
`cad/spec/robots.json`, which is `cadSpec()`'s output over `cobotSpec.ts`, `cabinetEnvelope.ts`, `cleanArmSpec.ts`,
`cleanArmPlacement.ts`, `washSpec.ts` and `vehicleEnvelope.ts`. Two tests hold it:

- `cadSpec.test.ts`: the committed snapshot equals `cadSpec()`. Change a robot and it fails until the snapshot is
  rewritten (`CAD_SPEC_WRITE=1 npx vitest run src/lib/robotics/cadSpec.test.ts`) and the CAD rebuilt.
- `cad.test.ts`: the built GLBs are the twin's robots: the charge arm's J1..J6 at `cobotSpec`'s offsets and its
  connector face at the TCP, `tool` past the flange; each joint's stowed angle is the twin's `STOWED`; the clean arm's
  nodes are `buildCleanArm`'s at `cleanArmSpec`'s offsets with the twin's home pose; the wash machine's rails at
  `washSpec`'s track and its home at the twin's; and every bill-of-materials line is placed exactly as often as counted.

The tab's poses are the twin's own code, not copies: the charge arm stowed (`STOWED`) or connected (`solveIK` to a
rear-quarter port, and `catalog.test.ts` checks that `forwardTCP` of the result is the port); the clean arm at home,
over side A and in the cabin (`cleanJointsAt`, through `buildCleanArm.poseCleanArm`'s node mapping); the wash machine
at home, mid wash pass, dry pass and on the roof and front sensors (`programPoseAt`). Its run steps are the twin's phase tables
(`NOMINAL_SEQUENCE` and `ARM_TIMING_DEFAULTS`, `CLEAN_CHAIN` and `CLEAN_PHASE_S`, `washChain` and `PASS_NOMINAL_S`).

## The machines (as built 2026-11-16, finding 24; OTTO-TIRE 2026-11-17)

| robot | parts | different parts | screws, nuts, washers, pins | mass | STEP (zip) | GLB |
|---|---:|---:|---:|---:|---:|---:|
| OTTO-CHARGE ARM (rail bed, two-connector electric head, its whole charger, supply from the site) | 1,231 | 339 | 720 | 1,593 kg (with its bed, carriage, cross-slide, riser, charger and supply) | 48.6 MB (9.3) | 9.2 MB |
| OTTO-CLEAN ARM (with its power and its vacuum and air drops) | 276 | 130 | 147 | 376 kg (with its canopy steel) | 8.1 MB (1.5) | 2.5 MB |
| OTTO-WASH (touchless, 2 detail arms, bay supply) | 2,835 | 320 | 1,648 | 6,046 kg | 44.0 MB (8.3) | 9.6 MB |
| OTTO-TIRE (2026-11-17: in-ground lift, portal, 2 wheel robots, racks, cabinets, its feed) | 2,399 | 249 | 1,541 | 8,059 kg | 28.6 MB (4.5) | 6.9 MB |

(The table read 1,052, 258 and 2,777 parts after finding 19 drew the supplies, and findings 20 to 23 did not bring it
up to date: the rows above are from finding 24's build. Before finding 19 it read 966, 408 and 2,639; the clean arm's
408 was already stale, at 238.)

(Fewer fasteners than the first pass: where the clash check found a screw standing in another part, or holding a part
the new layout leaves out (the wash beam's cover, the clean arm's mast cap and first hose), it went. The masses went
up: the actuators came out longer, the wash machine's beam became a box girder, and its drag chain trough's floor now
runs to the rail's anchor plates.)

**Every STEP is re-imported by the build before it is published** (`build.py step_check`): each placed part must come
back as a named solid and every solid must pass OpenCascade's validity check, or the build stops. As built
2026-11-15: 1,069, 263 and 2,794 named parts (the counts include the reference context parts), 1,759, 395 and 4,236
solids, 0 invalid.

Through-bolted steel joints are drawn as they are assembled (`std.bolt_stack`): bolt, a washer under the head, the
clamped plates, a washer and a lock nut (the wash machine's leg flanges, its blower feet and pillow blocks, the clean
arm's header clips and column top).

Masses are each solid's volume times its material's density, except a bought assembly drawn as its envelope (a foam
brush, a blower, a gearmotor, a cabinet), which carries a class mass marked "catalogue class mass" in its line. The
site pad and the charger cabinet are drawn for context, marked reference, and left out of every total.

### The robot joint (`actuator.py`)

Every rotary joint of both arms is one parametric module, built the way a cobot joint is: output flange, preloaded
cross-roller bearing, strain-wave gear set (flexspline cup, circular spline, wave generator), frameless motor (stator,
winding, rotor), spring-applied power-off brake, motor and output encoders (the pair detects gear wind-up and
collisions), servo drive board with safe torque off, seals, O-rings and every screw, dowel and retaining ring. Sizes
17, 20, 25, 32, 40 and 50. The parts that turn with the joint are in the joint's node, so the tab poses it; the rest
stay with the parent link.

### OTTO-CHARGE ARM

Riser weldment on 4 injection anchors, mount plate, J1 (size 40, motor bell inside the riser), cast turret, J2 (size 50)
with a gas-spring balancer, 1.344 m cast upper arm, J3 (size 40), 1.142 m cast forearm, spherical wrist J4/J5/J6
(sizes 25, 25, 20), ISO 9409-1 tool flange, 6-axis force and torque sensor, lockable compliance unit, DC combo
connector with its contacts, face seal, bumper, latch hook and solenoid, a sealed vision pod with its 2 camera modules,
time-of-flight module, IR illuminator board, window and gasket, the power path in the arm (6 DC terminal boxes and 4
booted flex links, finding 16), safety laser scanner, emergency stop.

**Load check, from the CAD's own masses** (`charge_arm.torque_budget`): at full horizontal reach J2 carries 1,602 N·m
of gravity and J3 476 N·m (112.7 kg and 50.8 kg distal, plus an assumed 4 kg of hanging cable). A size 40 gear's
repeated peak is 738 N·m: J3 has ×1.55. A size 50's is 1,274 N·m, under J2's load, so J2 needs a balancer. A search
over the balancer's preload and rate picked a rate of zero, a constant force: the signature of a nitrogen gas spring,
not a coil spring. With a gas spring of 15 % progression (10.0 kN extended, 175 mm stroke, 320 mm under and 160 mm
over the axis) the J2 gear sees at most 310 N·m over the joint's ±110° balanced travel (×4.12). At the ports the twin
serves, J2 stays between 18.7° and 64.7°. Dynamics and the cable's pull are not in these figures. (The distal masses
went up from the first pass, 96 and 42 kg: the actuators are longer with every part in its own space.)

**The base stage and the two-connector head (2026-11-13).** The arm no longer stands on a fixed pad. From the floor
up: 2 bed beams (RHS 120 x 80 x 6) on plates, grout blocks and M16 injection anchors, each with a size 25 profile
rail, the rear one with a module 3 rack; a carriage plate on 4 blocks with a rack-and-pinion drive (`CR_X`, 1.3 m
toward the car's nose and 2.5 m toward its tail); on it 2 size 20 cross rails, a 20 x 5 ball screw and a saddle
(`CR_Z`, 0.65 m toward the car, 0.06 m away); the riser, shortened, on the saddle. The power and coolant lines run in
a cable chain in a steel-lined channel in the slab, with a second chain of the same size across the carriage (finding
19 draws them from the cabinet). `CR_BED` is the
bed's set position, not a drive. The tool is a holder with 2 connectors side by side, CCS1 and NACS, 100 mm each side
of the tool axis, each on a 90 mm plunge actuator (`HD_CCS`, `HD_NACS`) with its own contacts, seal, bumper, latch and
solenoid (the actuators are electric since finding 24; they were pneumatic cylinders). The mass went from 313 kg to
833 kg: the bed, its anchors and the carriage are steel. The six-axis arm's links and joints are unchanged.
**The head is heavier, and the load check moved with it** (`charge_arm.torque_budget`, rebuilt 2026-11-13): at full
horizontal reach J2 now carries 1,902 N·m of gravity (131.1 kg distal) and J3 575 N·m (62.8 kg), against 1,602 and 476
with the one-connector tool. J3's size 40 gear has x1.28 on its 738 N·m repeated peak, down from x1.55. The balancer
search now picks a gas spring of 11.85 kN extended (was 10.0 kN), and the J2 gear sees at most 365 N·m (x3.49, was
x4.12). The figures in the paragraph below are the one-connector tool's. J3's margin is the one to watch if the head
gains mass: dynamics are not in these figures.
The slab under the bed, the grout blocks, the channel liner and the pad are reference parts: drawn in the tab, left out
of the totals and out of the yard's model. The cabinet beside the arm was a reference envelope too, until finding 22 drew
it with its inside, its wiring and its site feeds (`charge_cabinet.py`), and finding 23 made it a whole 350 kW charger. Its parts count in the
totals, and the yard leaves them out (`yard_hidden`) because it draws its own cabinet box (`ChargingField`). Why these additions, and what each vehicle's mate uses of
them: `docs/CHARGE-ARM-REACH.md`.

### OTTO-CLEAN ARM

Canopy header (RHS 200 × 180 × 8) on 4 angle clips under two purlins, SHS 200 drop column, J1 (size 32, its motor bell
inside the column), welded box links with top covers and energy chains, J2 (size 25), J3 on a slewing bearing driven by
a servo gearmotor through a 3:1 belt, a 3-stage mast (rack and pinion on stage 2, a doubling belt for stage 3, acetal
wear pads), J4: a size 17 strain-wave gear unit in the fork's cheek, turned by a 200 W servo motor behind the hub through
a 2:1 toothed belt (design finding 9), the vacuum crossing the joint through the hub's hollow stub, a swivel on the other
cheek and a duct up through the fork into the mast, a 4-tube
carbon wand that is itself the vacuum duct (3 tubes slide, a third of the reach each, on lip seals; a ball-screw drive and
cables), and the nozzle (worm-driven pitch, vacuum duct, air knife, brush lip, light ring). Vacuum riser, hoses and
clips, J2's two drum covers, link covers and the carriage lid. The mast stages are the vacuum duct from J3 to the wrist.
Nothing on the wrist stands more than 95 mm from the pivot along its axis. Under the wand's base tube, by the wrist, rides
the cabin vision pod: 2 cameras, a depth module and a 60 GHz radar, with its own vision board (finding 26).

### OTTO-WASH

Two galvanised channel rails on anchor plates with a buffered stop at each end, trolleys with PU wheels, side rollers
and a geared travel motor inside each trolley, post-and-brace legs with cladding, a box-girder beam, stainless spray arch with 23 nozzles and 4 solenoid valves,
a top air knife on 2 telescoping lift columns with a servo gearmotor each, two side air knives, 3 blowers and their
ducts, the valve manifold and arch feed hose. No brush and no vacuum wand. Beside the car, two detail arms (finding
18): each is the charge arm's six-axis arm (`charge_arm.build_chain`, the same castings and actuators) on a pedestal
on a carriage, with a servo gearmotor and pinion, on a floor track of 2 profile rails and a rack on a steel beam with
anchor plates and end stops. Each carries a polishing head (force sensor, floating joint, backing plate, microfibre
pad), a wrist camera and a pure-water mist nozzle, and has a cable chain beside its track and a dock at the exit end
(post, rinse cup, signal). The stop light, beacon,
the control cabinet on the inner side of the west leg, and the supply drag chain in a covered trench inboard of the west
rail, clear of the travel drive. Nothing stands outboard of the trolleys (design finding 8).

### OTTO-TIRE

The service bay's wheel change (2026-11-17, docs/OTTO-TIRE.md, `robots/tire_bay.py`). An in-ground twin-post lift: 2
rams in casings under the floor, 4 arms on worm slewing drives that swing and slide to the lift points, a pad with a
load cell and a camera on each, lock bars and pawls, a power unit on the north wall and its 2 oil pipes under the slab.
A portal on 2 floor rails, driven by a pinion on a rack in each end truck, its beam 3.10 m up. Under the beam, 2 wheel
robots: a trolley, a slewing ring with a slip ring and a fibre rotary joint on its axis, a guide frame and a Z-beam, a
tilt actuator (the robot joint of `actuator.py`), and the head: 5 nutrunner spindles on a turning cluster with a scroll
ring for the pitch circle, a magnet in each socket so no nut is ever loose, 2 powered rollers that hold the wheel by its
tread, 4 suction cups for an aero cover, a 3D camera and an axis camera. 8 floor cradles for NEW and OLD wheels, a socket
rack each side for the 17 mm set, a cover nest on each leg. The bay cabinet, the portal cabinet, the head drive box on
each robot, 4 cable chains, the floor scanners and the emergency stops, every conduit under the slab, and the bay's feed
from TX-AUX. The electrical design (the feed, the load, the conductors, the fault current, the feeders and the conduit
fill) is in docs/OTTO-TIRE.md and `src/lib/siteService.ts`.

## Every part against every other: the clash check

`cad/clash.py` builds each robot again and places every solid where the assembly puts it, at the stowed pose and at
every pose in `cad/spec/poses.json`: each pose the tab offers, and the middle and the end of every step of the robot's
cycle, from the twin's own pose code (`cadPoses.ts`). It finds the pairs of parts whose boxes overlap and measures the
volume they share with an OpenCascade boolean. A pair inside one rigid body is measured once; a pair across a joint is
measured again at every pose.

A measurement depends only on the two parts and on where one stands in the other's frame. So the check measures a
pair once for each such placement and uses that answer again wherever the same two parts stand the same way: at a
later pose in which neither moved against the other, and in a second copy of an assembly (the wash bay's two detail
arms). A part number is one solid, so the answer is the same answer. A flexible line's solid is made anew at each pose,
so a pair with one in it is used again only when neither it nor the other part moved at all (its volume, its centre
of mass and its place are the same). And before any pair is measured, each part's own box where it stands is tested
against the other's (the separating-axis test): a part turned 45 degrees has an axis-aligned box far larger than
itself, and at an arm's working poses those boxes overlapped by the hundred. The test errs toward keeping a pair. The
wash bay with its two arms did not finish in two hours without these (2026-11-12). With them it takes 18 minutes. On
the clean arm they give the same findings as before (no clash, no loose group, the same 185 expected overlaps and the
same 407 touching pairs) from 2,691 measurements in place of 9,045. The report says how many pairs it looked at and how
many it measured (`pairsChecked`, `pairsMeasured`).

Some overlap is expected and is counted, not flagged: a screw's shank in a tapped hole the CAD does not draw (only if
the shared volume lies inside the screw's own hole cylinder, below its head), a seal pressed into its groove, a
retaining ring in its groove, and the drawn teeth of a gear mesh. Anything else is a **clash**. A second test runs at
the stowed pose: every part must touch another (within 0.3 mm) and the graph of touching parts must be one piece. A
group that touches nothing else is a **loose** group: a part, or a set of parts, held by nothing.

The report goes to `public/cad/<robot>.clash.json` with the digest of the GLB it checked. `cad.test.ts` fails if a
report does not describe the committed GLB, if it did not run at every twin pose, or if it finds more clashes or loose
groups than `cad/clash_baseline.json` allows. The baseline only goes down. The Robotics tab shows each robot's report.

As run on the committed CAD (`public/cad/<robot>.clash.json`):

| robot | poses | pairs measured | clashes | loose groups | expected overlaps (screws in tapped holes, seals, retaining rings, gear meshes) |
|---|---:|---:|---:|---:|---|
| OTTO-CHARGE ARM (2026-11-16, finding 24: the electric head, no air) | 34 | 104,306 (35,609 measured) | 0 | 0 | 845, 13, 9, 3 |
| OTTO-CLEAN ARM (2026-11-15, finding 23: the covers' screws on the rim) | 42 | 8,468 (3,269 measured) | 0 | 0 | 214, 0, 1, 4 |
| OTTO-WASH (touchless, with 2 detail arms, 2026-11-15, finding 22) | 37 | 68,860 (15,237 measured) | 0 | 0 | 1,997, 24, 18, 6 |

No clash and no loose part is left in any robot, at any of the twin's poses, and `cad.test.ts` holds all three at
zero. Design findings 6 and 7 were fixed in the CAD without a change to the twin, and so were 8 and 9, which the yard's
clearance tests found (below).

### What it found, and what changed

The first run, on the CAD as the first pass committed it and at the stowed pose only, found 617 clashes and 9 loose
groups in the charge arm, 511 and 8 in the clean arm, and 376 and 60 in the wash machine. Most were in a few causes:

1. **The wash machine's right side was drawn on top of its left.** Its wand column, brush carriage, rack, air knife and
   duct were built with their side's position inside the solid, and both sides used one part id, so the right side
   reused the left side's solid. The right side brush hung in the air. Each solid is now built at its own origin and
   placed. The build now refuses one part id with two different solids.
2. **Inside every joint actuator, parts shared space.** The front shaft bearing, the winding end turns, the brake and
   the encoders were stacked into the same 20 mm; the rotor, brake, encoder and wave generator bores were smaller than
   the hollow shaft that runs through them; the rear cover was turned into the housing; and 12 M6 screws stood on a
   25 mm circle. The stack is now built station by station from each part's own extent. Every size checks with no
   clash and no loose part. The actuators came out longer (below).
3. **Every lip seal was a solid disc.** Its web was drawn with two equal radii. This was in the standard parts, so in
   every seal of both arms.
4. **Nothing held the actuators.** Each sat in a bore 0.5 mm larger than its housing, so the contact test found both
   arms in pieces. The bores now fit.
5. **The charge arm's castings ran through their own actuators.** The upper arm and the forearm swept from their cheeks
   through J2 and J3. Each cheek now climbs beside its actuator, and a bridge crosses over it, clear of the boss.
6. **The clean arm's J4 was mounted backwards,** through the wrist hub and the wand. Its J3 pulley had a bore larger
   than its own diameter round the mast, and the mast's rack, pulleys and belts were thicker than the 12 mm gaps between
   its stages.
7. **The wash tools hung from nothing.** The beam was two chords with a gap between them, under which the top brush,
   the side brushes and the wand columns hung. It is now a box girder: the chords at full height and a 4 mm deck top and
   bottom.
8. **Every sliding joint's limits were in millimetres,** where the viewer reads metres: the sliders went to 1,727 m. A
   new test keeps every limit in the viewer's units and every pose and cycle frame inside the limits.
9. **On a top-face workplane CadQuery turns local x to world -X.** The connector's contacts were drawn mirrored from
   their holes.

The poses found more, which the stowed pose could not show:

10. **The wash machine's two vacuum heads met in the middle of the car.** Each wand had 1 reach tube with its head 640 mm
    out, so at the twin's vacuum pose the heads stood 0.27 m into each other. Each wand now reaches with 2 telescoping
    tubes (a joint each, half the twin's reach each, 60 mm kept inside the tube outside at full reach), and its head
    starts beside the slide block. At full reach the heads stop 89 mm apart. The twin's head starts at the column, so
    the CAD's head ends 125 mm further in than the twin draws it.
11. **The wash machine's right trolley drove through its own drag chain.** The chain's trough lay beside the rail, under
    the travel gearmotor and a guide roller. It now lies outboard of the gearmotor, and its floor runs under the
    gearmotor to the rail's anchor plates, which hold it.
12. **The clean arm's wand swung through its own hose,** the hose loop from the wrist fork to the wand, when the wand
    hangs down. The vacuum now crosses J4 on its axis: through the hub's hollow stub, on a thin-section bearing in the
    fork, into a swivel on the fork's outer face. The wand's tubes also stood behind the pivot (design finding 3).
13. **The charge arm's cables ran through its castings.** Each run was a spline through 4 or 5 points, and between the
    points it bulged up into the casting. Each run now follows the casting's face, 1.5 mm under it, through points
    sampled along it, and passes through the clamps' bores.
14. **Smaller ones in the charge arm.** The balancer's crank clevis opened away from its rod, so its base stood across
    the rod's neck. J3's front clamp ring, its bearing and its screws stood in the upper arm's flanks. The riser's anchor
    nuts stood in the tube's corners (the anchors are now 380 mm apart, not 350). The wrist light ring stood on the J6
    clamp screws' heads (it is now round the socket ring). The retract unit's brackets had flat tops against a curved
    casting (their flanges are now cut to it). J6's cable gland met the wrist yoke. And the J2 and J3 drum clamp
    screws' heads stood 1 to 3 mm proud of their bosses, where the upper arm's and the forearm's bridges turn over them
    at the port: they now sit in counterbores.

15. **The charge arm's base stage and head (2026-11-13).** The first all-pose check of the new parts (34 poses: stowed,
    each fleet vehicle's mate and its base position with the arm folded, and the cycle) found 3 clashes and 3 loose
    groups. The J1 actuator's cable gland stood 2,324 mm3 into the riser's base plate, because the riser is shorter on
    the saddle than it was on the pad: the plate now has a 180 mm hole under the actuator. Each connector's latch
    solenoid sat 109 mm3 into its connector body: it now sits on the latch's tail, 1 mm clear of the body. And the 2
    bed beams and the cable channel were held by nothing, because a rail block runs 0.5 mm off its rail and the check
    counts 0.3 mm as touching: the floor slab is now drawn (a reference part), and the grout blocks stand on it, the
    channel is cast into it and the pad is cast 150 mm into it. After: 31,024 pairs measured, 0 clashes, 0 loose
    groups.

## What the CAD found (design findings)

1. **J2 needs a balancer, and it should be gas.** Above. The twin draws no balancer.
2. **The pitch actuators are longer than the drawn drums.** The twin draws the J2 drum 135 mm wide. Built with every
   part in its own space, a size-50 joint is 317 mm long along its axis (size 40: 276 mm, 32: 243 mm, 25: 205 mm, 20:
   182 mm). The extra length lies along the car, not toward it. The depot's clearance tests measure the drawn arm, not
   this envelope.
3. **The clean arm's wand needs 3 sliding tubes, not 2.** The twin draws a 0.45 m base tube and 2 tubes that each slide
   half of the 0.92 m reach. Each of those is then 0.52 m long, longer than the base tube, so retracted they stand
   120 mm behind the pitch pivot. The twin hangs the wand straight down while it is retracted (14 of its 41 poses), and
   then the tubes meet the wrist fork and the mast's foot, 100 mm above the pivot. With 3 sliding tubes of 0.37 m every
   tube lies inside the base tube when retracted; the innermost is still the twin's 44 mm tube. (The wrist's own width
   along its pitch axis is finding 9.)
4. **The wash wands need 4 stages, not 1 tube.** The twin draws one tube scaled to the drop. A column that drops
   2.38 m and stows its head just under the beam stood 4.75 m high with 3 stages, 4 cm under the wash hall's 4.79 m
   roof. With 4 stages it stows at 4.23 m (`cad.test.ts` keeps it 0.3 m under the roof).
5. **The clean arm's mast turns 462 degrees in one cycle.** The twin's choreography turns J3 from -177 to +285 degrees
   against link 2 (measured over `CLEAN_CHAIN` by the joint-limits test). A hose or a cable cannot cross that, so the CAD
   carries the vacuum across J3 in a rotary union with a slip ring on the mast axis, and the mast stages are the vacuum
   duct down to the wrist.

6. **The charge arm's forearm passed through its upper arm when the twin folds the elbow.** The twin stows the arm
   with J3 at 2.3 rad (132°), folded back to within 48° of the upper arm, folds it to 109° at the port, and draws both
   links in one plane. The CAD's castings are as deep as the twin draws its links, so they overlapped by 114,050 mm³
   stowed and 15,491 mm³ at the port, at every step of the charge cycle. **The CAD now jogs the forearm** (`FORE_JOG`):
   its first 330 mm runs 190 mm out along the elbow axis, 120 mm wide and as deep as before, and swings back to the
   arm's plane by 640 mm, so the wrist is where the twin puts it and its kinematics do not change. The upper arm's last
   155 mm before its J3 boss narrows to 110 mm (`UPR_END_W`), so the forearm's cheek plate folds past it. The twin
   draws both links in one plane, so its picture of the arm does not change.

7. **The wash machine's top brush and top air knife travel further than fixed guides can.** Over the hood the twin
   lowers the top brush 1.80 m (its axis to 0.93 m above grade) and the top knife 2.00 m (to 0.87 m). The beam's
   underside is 3.30 m up, and the brush's guides stand over the car's flanks, so a guide that reaches that low stands
   below the roof (1.46 m) as the machine passes over the car. The first CAD's 2 lift rails guided 1.39 m of the
   brush's lift, and its knife hung on its duct. The joints-limit test found it (`cad.test.ts` checks every frame of
   every cycle against every joint's limits). **The CAD now hangs each tool on 2 telescoping lift columns,** the wand
   columns' scheme: a sleeve fixed through the beam and 3 stages, each a third of the lift, 74 mm kept in the stage
   outside at full travel. The sleeves end 2.91 m (brush) and 3.23 m (knife) above grade, above the car's roof, and
   the knife's columns stand 4.01 m high stowed, 0.78 m under the wash hall roof (`cad.test.ts` keeps 0.3 m). The twin
   draws neither mechanism, so its picture of the machine does not change.

8. **The wash machine was wider than the end bays.** The wash hall's outer walls stand 7.4 u (3.541 m) from the drive
   lines of bays 1 and 3 (`structurePlan.WASH_SHELL`), and the twin's trolleys end 48 mm short of them. The CAD hung a
   travel gearmotor outboard of each trolley (to 3.795 m from the drive line), the control cabinet on a leg's outer face
   (3.679 m) and the drag chain's trough outboard of a rail (3.950 m), so in bay 1 the cabinet and the trough stood in
   the west wall, and in bay 3 a gearmotor stood in the east wall. Found when the yard first drew the CAD
   (`cadYard.test.ts`: every part at every pose against every bay's walls and partitions). **Fixed in the CAD:** each
   gearmotor and idler block now sits inside its trolley's inner wall (the gearmotor turned helical-bevel, its motor
   standing up), the cabinet hangs on the inner side of the west leg between the arch brackets, and the trough lies
   inboard of the west rail, its floor running on to the rail's anchor plates. Nothing stands outboard of a trolley:
   48 mm to the walls. The machine also got a buffered stop at each rail end, which the yard's simple rails had and the
   CAD had not.

9. **The clean arm's wrist had no room for its drive.** The twin holds the wrist pivot 0.20 m off the car in every
   working pose (`cleanArmSpec.pivotZ`) and every part but the wand 0.10 m off the car and the open doors. That leaves
   the wrist about ±95 mm along its pitch axis. The CAD's size 20 actuator on that axis stood 250 mm out along it, and
   when the wand reaches in at an angle the axis turns toward the car: the actuator went 47 mm into the car's outline
   (into the open door's opening) and came 19 mm from an open door; the swivel on the other end came 73 mm from the car.
   Found when the yard first drew the CAD. **Fixed in the CAD:** a size 17 strain-wave gear unit in the fork's cheek,
   turned by a 200 W servo motor behind the hub through a 2:1 toothed belt; a compact swivel; a duct up through the
   fork into the mast in place of the hose (which had come 41 mm from an open door). The wand side J4 turns weighs
   5.15 kg and holds 24 N m level at full reach, under the gear's 70 N m repeated peak (`cad/SOURCES.md`). The wrist now
   keeps 0.104 m off the car and 0.109 m off the doors over the whole cycle, on both stall columns. The twin draws neither, so its picture of
   the arm does not change. With margins that thin, a bigger pitch drive needs the twin to stand the pivot further out,
   and the wand's spare reach is 28 mm (0.892 of 0.92 m used).

10. **The clean arm's J1 and J2 could not carry a hose.** J1 swings the arm 178 degrees round the column in a cleaning
    cycle and J2 folds link 2 54 degrees under link 1. A hose from the column would pass through the column at
    mid-swing, and at J2's fold its 2 ports stand closer than its bend allows. The energy chains first drawn there
    were decorative: they crossed no joint the way the joint moves. **J1 and J2 are now built as J3 was (finding 5):**
    the vacuum, the air and the signals cross each joint on its axis in a rotary union with a slip ring, the joint is
    driven off its axis by a pinion on a ring gear, and the duct and the cables run inside the links.
11. **The charge cable stopped at every joint.** It was drawn in 3 rigid runs, clamped along the turret, the upper arm
    and the forearm, with a retract unit under the upper arm, and nothing crossed J1, J2 or J3. Its gland on the
    connector was an M20, for a cable 35.7 mm across. A 500 A liquid-cooled cable bends no tighter than 357 mm when it
    moves, so it cannot follow a 6-axis arm through its joints. **It now does not ride the arm:** it comes up out of
    the cabinet roof into a slip ring and coolant union in the hub of a take-up wheel (820 mm, groove radius 380 mm),
    lies in the rim's groove, leaves it in the wheel's plane at a fixed point above the cabinet's front edge and spans
    free to a side outlet on the connector, through an M50 swivel gland. A spring turns the wheel back, so the span
    keeps 1.36 times its chord: never slack onto the car. The span's anchors, outlet directions and ratio were searched
    over the duty cycle's poses. Over 11,070 poses (every inlet and every corner of the window) the tightest bend is
    418 mm (against 357 mm). Over 5,275 the span stays at least 52 mm from the arm, its free length runs 2.72 to
    3.91 m, and the wheel turns 178 degrees. A first draft let the span turn sideways as it left the rim. The clash
    check found it riding up the wheel's flange at most poses, so it now leaves in the wheel's plane, and the groove is
    56 mm wide for its 40 mm sleeve (as it leaves, the span keeps at least 3 mm off the flange). The arm's zero
    pose (straight up) is outside the cable's reach: it would bend the cable to 251 mm. The twin never plays it, so the
    Robotics tab no longer offers it and the clash check no longer tests it. The joints' own power and network (a 10 mm
    hybrid cable) runs inside the arm through the hollow shafts of J1 to J5. J6's bore (9.4 mm) is too small for it, so
    the tool's cable and air line ride with the charge cable in its sleeve.
12. **No line can loop across the clean arm's wrist (J4).** J4 turns 135 degrees, and the wrist keeps only 4 to 9 mm
    over the 0.10 m it must keep off the car and the doors (finding 9), so it cannot grow. The best loop of a 10 mm
    hybrid cable across it, searched over the cycle, bent to 27 mm against the 70 mm it needs. A 6 mm air line bent to
    21 mm against 30. **So nothing loops there:** the power and network cross in a flat-cable clock spring (8 mm thick)
    in the 10 mm between the hub and the +Z cheek, and the air crosses in a second passage of the vacuum swivel, in its
    old envelope. Their fixed leads run up the cheek and over the back of the fork's top block to a clamp. The mast's
    own supply changed for the same reason: a coil from the mast top can only end at the fork (the 3 stages are flush
    when the mast is in), and there it stood 79 mm from the car on one side of the fork and 80 mm from an open door on
    the other. A spring reel on the outer stage's back now pays the cable and the air line straight down, 12 mm off the
    stage, to that clamp, inside the wrist's outline.
13. **The wash machine's drag chain stood in the side air knife's path.** On the floor its upper run stood 0.43 m up;
    the retracted right knife's foot is 0.26 m up, over the same strip of floor, at every gantry position. Its moving
    end was also drawn fixed: the chain did not follow the machine. **The chain now runs in a covered trench**
    (floor 0.52 m down, galvanised liner, slotted checker-plate cover with brush strips, tied to the rail anchor plates).
    A driver duct joins its moving end through the slot to an arm on the trolley's inner wall, and a conduit takes the
    lines up the leg to the cabinet. Its bend rolls at half the machine's speed over the whole 7.37 m of travel.
14. **The wash wands' cable reel stood in the reach tubes and the arch.** Hung under the beam, its drum met the reach
    tubes at the stowed pose, and moved to clear them it met the spray arch. Its cable also climbed from the reel to
    the slide block at the stowed pose. **The reel now stands on the top deck,** outboard of the column, and pays its
    cable straight down through a conduit in the beam to an arm on the slide block.
15. **Two of the wash machine's stretching lines stretched further than their kind can.** Played through every program
    (`cadFlex.test.ts`), the top brush's coiled motor cable ran from 0.29 to 2.10 m, 7.3 times its shortest length;
    spiral cables are rated 3 to 5 times (`cad/SOURCES.md`). The top knife's bellows duct ran from 0.26 to 2.26 m as
    the knife drops 2 m to the hood, where a PU bellows folds to about 15 % of its length. **The top brush's cable is
    now on a spring reel** under the beam behind its lift column, and **the duct is a concertina duct on a steel coil
    frame** (its class folds to 5 to 8 % of its length; this one needs 11 %). The clean arm's mast line passed the
    same test as a coil (3.8 times) before finding 12 moved it to a reel.

16. **The charge cable was in the open, pulled off a wheel.** Chase, 2026-11-11: *"I dont think there should be an
    exposed cable that the arm pulls to extend out of a pulley. The wire needs to either be safely mounted inside the
    arm, or to the outside, OR charging is integrated into the arm."* Finding 11's answer (a take-up wheel on the
    cabinet and a free span of 2.7 to 3.9 m) is gone. **The current now runs in the arm.** Two insulated copper bars,
    40 x 10 mm, one a pole, run up the riser and inside each hollow link. At each of J1, J2 and J3 a link of braided
    copper in a sealed silicone boot (OD 60 mm) joins two terminal boxes, and one last booted link, 1.2 m, runs from
    the forearm to the connector across the three wrist joints (the wrist yoke has no room for a box: J4's bearing and
    J5's cheek fill both its sides). Nothing live is in the open, and no link is longer than 1.2 m.
    **Why the current does not go through the joints:** a joint's through-bore is the bore of its gear's cup hub,
    24 mm at J2 down to 9 mm at J6. That passes the joints' 10 mm cable and no more. **Why this works where finding
    11 did not:** the one-piece liquid-cooled cable bends no tighter than 357 mm, and a braid in a boot bends to
    80 mm. Each link's ends and length were searched over the twin's poses and then played through every phase at
    every inlet and every corner of the service window (11,070 poses, `cadFlex.test.ts`): no link bends tighter than
    its boot allows, and none comes within 0.10 m of the car. The bar size is a rule of thumb (about 1.4 to
    1.8 A/mm2, so 560 to 720 A for 400 mm2; https://payapress.com/busbar-sizing/, read 2026-11-11), not a rating:
    check it against the Copper Development Association's ampacity tables before a bar is bought. The connector's
    contacts stay liquid-cooled: two 8 mm coolant tubes, the tool's cable and its air line run with the bars and
    through each boot. (Finding 21: the forearm, which swings past the elbow, now takes 2 flexible conductors of 400 mm2
    in place of bars, and the coolant and air tubes, 8 x 6 and 6 x 4, run unbroken from the cabinet.) **What you still see:** four black boots, at the base, the shoulder, the elbow and the wrist. They are the arm's own, they move with it, and nothing is pulled from anywhere.

17. **The wash machine whipped the car with brushes and opened its doors in the wet.** Chase, 2026-11-11: *"I don't
    think it makes sense to have giant brushes that will be whipping the vehicle since a lot of AV's have extended
    areas with cameras and and lidar ... only rinses and dries, then ... an robot arm will locate all sensors and hand
    wipe gently with a cloth ... I don't think doors should open whatsoever once in the large external wash bay."*
    **The top brush, the two side brushes and the two vacuum wands are gone**, with their lift columns, carriages,
    drives, reels and vacuum units (finding 7's top-brush columns, finding 10's reach tubes and finding 15's brush
    reel go with them). The machine is now touchless: the arch soaks, washes with water jets and rinses, and the air
    knives dry. **Two sensor-wipe arms** then wipe each sensor. Each is 4 axes on the gantry's own travel: a carriage
    across the bay (1.73 m), a mast of 2 sliding stages (1.12 m), a wrist that turns the forearm in, aft or fore, and a
    hinge that swings the pad from face-down to face-on. A camera on the wrist finds each sensor, a nozzle mists it
    with pure water, and the pad on its sprung plate pushes no harder than its force sensor allows. **Choices made,
    and why:** the arms ride the gantry and not the hall's roof, so the gantry's travel carries them along the car and
    no second structure stands over the wet bay. They park beside the car's path, 1.1 m off the flank, and not over
    the roof, so a mast of 2 stages is enough (a column stowed above the roof needed 4 stages through the beam, and the
    beam's cross members stand in its way). The pad's plate is 45 mm smaller in radius than the pad, so beside the roof
    pod only foam is near the paint. **Held by:** `cad/clash.py` (38 poses, 9,520 pairs, 0 clashes, 0 loose parts),
    `washPose.test.ts` (the masts keep 0.10 m off the car at every moment, only the pads touch it, only at the four
    places, no deeper than a pad gives) and `cadYard.test.ts` (the same, measured on the CAD's own meshes).
    **Assumptions, stated:** the 10 N push limit and the wipe times are not from a source. The sensor places (the
    nose's and tail's upright face at 0.57 m, the front wings at 0.96 m, the roof pod) are the twin's one car shape:
    a real fleet needs each model's sensor map. Pad cleaning between cars is by hand, each shift: a pad wash station
    is not designed. (Finding 18 replaces these arms, and gives each pad a rinse cup.)

18. **The wipe arms rode the gantry, so the gantry had to stand over the car while a pad was on it, and each arm had 4
    axes.** Chase, 2026-11-11 (evening): *"swivel/mechanical arms similar to robocharging arm ... very delicate and
    able to move like a hand almost to reach difficult angles of cameras and sensors ... the wash arch ... stows at the
    front entrance, and then the detail arms come from the opposite end of the wash bay (the exit side) and come down
    each of their rails independently ... more like an assembly line."* **The 2 wipe arms, their cross rail, masts and
    wrists are gone. Two detail arms replace them.** Each is the OTTO-CHARGE ARM's own six-axis arm: `wash_gantry.py`
    calls `charge_arm.build_chain`, so the turret, the two cast links, the six actuators and the wrist are the same
    parts, and the twin solves it with the same `cobotIK`. One arm design is built, held in spares and serviced for
    both jobs. Each stands on a pedestal on a carriage (runner blocks, a servo gearmotor and a pinion) on its own
    floor track: 2 profile rails and a rack on a steel beam, anchored each metre, 2.10 m from the drive line, inside
    the gantry's rails. The tool is a polishing head: a 6-axis force sensor, a floating joint (6 degrees, 8 mm), a
    backing plate and a 120 mm microfibre-on-foam pad, with a camera and a pure-water mist nozzle on the wrist.
    **Choices made, and why:**
    - *The charge arm's arm, not a new one.* Its three wrist axes meet at one point, which is what "like a hand"
      needs: the pad turns about its own centre without leaving the sensor. A 4-axis arm cannot put a pad square on a
      corner lidar or on the roof lidar's shoulder.
    - *A floor track, not the gantry's rails and not the roof.* The gantry's rails stand 3.25 m out,
      too far for a 2.49 m reach to the roof's centre. A track 1.10 m off the flank puts every sensor in reach, and
      the gantry passes over it. Nothing new hangs over the wet bay.
    - *The gantry stows at the entrance and the arms dock at the exit.* The gantry's rails are 1.9 m longer so that it
      stows 2.3 m behind the car's tail, clear of an arm working on the tail from a carriage 3.0 m from the car's
      centre. Its drag chain is sized from that travel in the model. The docks stand
      north of the gantry's travel, so the two machines never share a part of the bay. A car drives in under the
      gantry and out between the docked arms, with 0.6 m a side.
    - *The pad turns a quarter turn each way and never spins free.* So no cable or water line winds up, and the last
      joint stays under its speed.
    - *Each dock has a rinse cup.* A parked arm's pad hangs in it, and a nozzle rinses the pad with pure water after
      each car. This closes finding 17's "pad cleaning is by hand". The dock's post is bolted to the track beam's north
      end, and a tie bar joins each track to the gantry rail's north anchor plate, so the tracks stay parallel to the
      gantry's rails and the whole bay is one assembly.
    **What the motion model found, and what changed** (`detailArm.ts`):
    - A wrist has two ways to any direction, and on one of them the forearm's roll reached its limit at the roof
      lidar and jumped a whole turn. The arm uses one way round the car's sides and the other on the roof, and turns
      over above its own track with the pad pointing down, where the wrist is well away from straight.
    - Moved at an even pace along the pad's path, the shoulder ran at 243 deg/s. Each part of a path is now as long as
      its line or its busiest joint's turn, whichever is more, and the program is timed so that no joint passes a
      1.75 m collaborative arm's speeds (120, 120, 150, 210, 210, 210 deg/s). The arms' work takes 145 s for 24 places.
    - A seat that ended early sent each arm's joints straight to the tuck, through the car. Now the pad backs straight
      off the way it faces, lifts if it is over the roof, and only then tucks. An arm is never hurried on the way home.
    - A leaned pad on the roof lidar's flat top dug 20 mm into it on one side. The lidar's window is its side wall, so
      each arm polishes 3 places round its top edge and no pad goes on the cap.
    **What the clash check found in the first build, and what changed.** It found 450 clashes and 4 loose groups, all in
    the new parts, and none of them was a rounding matter:
    - *The arm folded into itself.* With the track 1.10 m off the flank and the carriage beside each sensor, the elbow
      folded to 2.76 rad and the forearm's casting cut 36 cm3 out of the upper arm's. The wrist bent to 1.85 rad and
      its tube met its yoke. The charge arm never folds past 2.30 and 1.48, so its own check never found these. The
      motion is now held to 2.30 and 1.70 rad (`DETAIL_FOLD`): the carriage stops 1.0 to 1.65 m along the track from
      each sensor, the tuck pose is higher, and the corner lidars are met 20 degrees from above.
    - *340 rail screws stood 2 mm proud of their counterbores' floors.* Their heads are now on the floors.
    - *The carriage was too short for what stood on it.* The pedestal's foot stood on the gearmotor and on the block
      screws' heads, its bolts were under its own tube wall, and the pinion ran through the plate and a rail block. The
      plate is now 660 mm long with the rails 200 mm apart: the block screws are sunk in it, the foot's bolts are
      outside the tube, and the gearmotor stands south of the foot with its pinion's shaft in its own hole.
    - *The sensor bracket's screws went into the J6 socket ring.* The bracket now has a foot on the wrist tube's flat
      cheek, in the clear strip between the J5 flange screws and the socket ring.
    - *The floating joint's screws were inside its elastomer.* They are now between its 3 springs.
    - *The chain's carrier arm stood in the chain.* Its upright now lies on the outer side of the last link.
    - *The tracks, the docks and the gantry were 5 separate islands.* See the dock and the tie bar above.
    **Held by:** `cad/clash.py` (after the fixes: 37 poses, 66,264 pairs, 0 clashes, 0 loose groups), `detailArm.test.ts`, `washPose.test.ts` (both programs and 43 early
    ends) and `cadYard.test.ts` on the CAD's own meshes: the pad's face on the car (its foam gives 6 mm at the rim on a
    corner lidar), the head 53 mm off or more, every link and joint of an arm 0.13 m off, the gantry never within 0.5 m
    of an arm.
    **Assumptions, stated:** the joint speeds are a shorter arm's (above). The 5 N working push and 10 N limit are not
    from a source. The 24 sensor places are rays aimed at the twin's one car shape: a real fleet gives each model's
    sensor map, and the wrist camera corrects each point. No public source gives a measured time for a robot arm that
    polishes a car's sensors.

19. **The supply was drawn only where it moves.** Chase, 2026-11-14: *"how does that arm get electricity to it while
    it's sliding on the rail? I even see the charging cabinet behind the robotic charging arm, but it doesn't look like
    it's plugged into the arm itself or even the rail ... this needs to be studied and analyzed on all robotics."* He
    was right on all three. The charge arm's 2 chains were drawn, but no line reached their fixed end and the cabinet
    had no way out: this file said the arm was "fed by the cable trunk from the cabinet", and a trunk cannot follow
    3.8 m of rail. The wash machine's drag chain began at a point in its trench: no bracket held its first link and no
    line reached it. The clean arm had a vacuum riser in its column and no power at all. **Every line is now drawn
    from where the site hands it over to the tool** (the paths are in "The service lines", below): the charge arm's
    from the cabinet's floor, down through the pad, along a covered trench and
    the bed's channel, into the chain, up through the cover's slot and across the carriage to the riser; the wash
    machine's from a service panel on the bay's north wall, through ducts cast in the slab, a pit and a tray, into the
    drag chain and up the leg; the clean arm's from the canopy's cable tray and plant mains to a supply enclosure and a
    service unit on its column. **In the Robotics tab each path is one subsystem:** the charge arm's "Supply from the
    cabinet" (new: its lines, chains, driver, trays and ducts left the base and the power path, while the slab, the
    liners and the cover plates stay with the base, so isolating the supply ghosts them and shows every line from the
    cabinet's floor to the riser), the wash machine's "Bay supply" with "Control, supply and signals" for the drag chain,
    and the clean arm's "Power, control and network" with "Vacuum and air supply". The tab's Cut X and Cut Z show the
    buried runs in section. **Choices made, and why:**
    - *4 cores of 50 mm2 a pole, not 1 of 400.* A cable in a chain bends no tighter than 7.5 x its diameter, and the
      chain cable family used has no single core larger than 185 mm2 (27.5 mm, so R 206, too big for the bed's
      channel). 1 x 50 mm2 is 15 mm (R 112.5, inside the chain's 125) and carries 228 A at 30 C on its sheet; 4 in
      parallel carry 125 A each at 500 A, 55 % of that (igus chainflex CF310.UL data sheet, read 2026-11-14; source in `charge_arm.py`). The arm's
      bars stay 400 mm2: they are shut in the links.
    - *A covered trench and channel, not a chain on the floor.* People walk round the car beside the bed. A flush
      checker plate and a brush-closed slot leave nothing to trip on, and keep grit and water out of the chain.
    - *Each chain chosen by what it holds, from the maker's sheet.* While the lines were drawn, 3 chains were found too
      small for them. The CAD library drew a link to the size it was given and labelled that size "inner", and the wash
      machine's 2 chains were filled to their drawn width as if it were their inside. The charge arm's walls were a
      guess (12.5 and 8 mm). A chain's walls take 26 mm of width and 22 of height in the heavy class
      and 17 and 9 in the light one (igus product data for E4.42 and E2.26, read 2026-11-15:
      https://www.igus.com/product/series-E4-42, https://www.igus.com/product/series-E2-26; `std.CHAIN_CLASSES`).
      Now each chain is the narrowest of its class that holds its lines side by side, with the maker's clearances
      (10 % a cable, 20 % a hose): the charge arm's 2 chains 137 x 42 inside (163 x 64 outside, was drawn 160 x 56),
      the wash machine's drag chain 125 x 42 (151 x 64, was 120 x 50, with 117 mm of lines in it; its trench went from
      140 to 171 mm wide, its tray onto runners so its lines run straight into the chain), and each detail arm's chain
      57 x 26 (74 x 35, was 57 x 35 with 51 mm of lines in it).
    **Assumptions, stated:** what the charge arm's cabinet holds besides its rectifiers (the connector's cooling unit,
    the arm's controller and the base's 2 servo drives) is a layout decision, not a bought cabinet's contents (finding 22
    drew the cabinet, and finding 23 made it a whole 350 kW charger: its power modules are in it). The
    hoses' and small cables' diameters are typical of their kind, not from a sheet. The derating of 4 loaded cores in
    one chain (about 0.65 at 45 C) is from memory of IEC 60364-5-52, not re-read: the cable maker confirms it before a
    cable is bought. The lines inside a chain or a duct are not drawn one by one. The clean arm's disconnect a person
    reaches from the ground is on the canopy's board, site work, and is not drawn.
    **Still open, found in the same audit:** the wash bay's 2 detail arms get their supply to the carriage (above), and
    their joints' cable runs inside the arm as the charge arm's does. Not yet drawn: how the mist nozzle's water and the
    polishing head's and camera's signals cross the wrist. The joints' through-bores are 18.8 mm at J1 and J3, 23.5 at
    J2, 11.7 at J4 and J5 and 9.4 at J6 (the cup hub's bore, `std.swg_dims`), so a 6 mm water tube can ride beside the
    10 mm joints' cable through J1 to J3 but not through J4 and J5: the water must cross the wrist outside the arm, as
    the charge arm's last booted link does, to a feed block at the nozzle (the nozzle is drawn screwed into the end of
    an 8 mm plate, which cannot take its G 1/4 thread). The camera's and the force sensor's signals could instead ride
    the joints' own network to a connector at J6, but no such connector is drawn. The camera, the J6 socket and the car
    stand within a few centimetres of that path, so it needs its own design pass and clash check.
20. **Up close, the yard drew the robots coarsely, and close inspection found gaps.** Chase, 2026-11-15: *"If you are close enough
    there's discrepancies between some of the robotics and floating items or just square opaque systems ... There cannot
    be gaps between cables randomly plugging into charging system or just floating off of robotic arms with gaps ... I
    need super high-level 4K detail when it comes to some of these integrations from a robotic standpoint."* He was
    right. Up close the yard drew each robot from its depot model (no fasteners, coarse, some parts as boxes), and
    measured against the CAD the models had real defects:
    - **Lines that stopped short of what they plug into.** Each boot of the charge arm's power path ended bare on its
      box's face; the forearm's sat 20 mm off the casting (its box is inside the hollow forearm), and the wrist boot sat
      12 mm past an M50 gland too small for a 60 mm boot. Each boot now ends in a fitting it slides 18 mm into: CHG-BFT
      on a box's face, and CHG-BF1B, CHG-BF3B and CHG-BF4A cut to the casting they stand on (CHG-BF3B went with finding
      21, when its box moved outside the forearm). The head's outlet takes the
      wrist boot in a boot outlet adapter (CHG-BTO) where the gland was. The clean arm's wand cable stopped 4.6 mm short
      of the knuckle: an entry block (CLN-WCE) now takes its end, and a boss on the knuckle now carries the nozzle air
      loop's fitting, which stood off it.
    - **Parts that hung in the air.** The wash machine's side air knives slid on a joint with nothing to slide on. A
      toothed belt axis under the beam now carries each one, with its carriage, its hanger and its gearmotor (WSH-SAX,
      WSH-SAC, WSH-SAH, WSH-SAM). The arm chains ran to the pedestals with no duct between: an elbow duct bolted to each
      pedestal now takes their lines (WSH-DCXL, WSH-DCXR).
    - **Boxes where the parts are.** The yard drew each cable chain as a box. It now draws each chain link by link, with
      each line in its own lane inside. The emergency stop was one red solid. It is now its yellow housing and its red mushroom.
    - **Tubes drawn inside out.** The viewer's tube mesh wound its faces the wrong way, in the yard and in the tab, so a
      line showed its far wall. Fixed, with end caps.
    - **A rigid line's far end, which the contact test cannot see.** The contact test passes a part that touches
      anything, so a cable held at one end passes with its other end in the air. A new check, `cad/line_ends.py`, holds
      both ends of each rigid line (`cadEnds.test.ts`), and it found 2 such ends on the clean arm. The hybrid cable to the mast reel
      began 6 mm under the mast collar's foot, 28 mm from any part. It now leaves the mast top through an outlet on the
      collar (CLN-MOB). The wrist's fixed air line stopped 1 mm short of its clamp, and now reaches it.
    - **A boot that bent past its limit, and no test found it.** At the Tesla Cybercab's mate pose the J2 link bent to 65
      mm, and its boot allows 80. The duty-cycle sweep never visited that pose. With its ends straight in their collars it
      bent to 53 mm and cut its collar, and the clash check found it. The link is now 1,200 mm and bulges toward the
      turret only: 141 mm at that pose. The wrist link is now 1,250 mm, with half its bulge from its own weight: 88 mm.
      `cadFlex.test.ts` now also sweeps each fleet car's mate pose.
    **Up close, the yard now draws the CAD itself** (see "Up close: the detail model", below). `cadDetail.test.ts` measures
    what this finding fixed, on all 3 models: no part floats (each part touches what holds it, within 1 mm on the full
    and detail models and 10 mm on the coarse depot model). Each line's end sits in what holds it, at each twin pose.
    Each line that a chain carries stays inside the links and keeps its length. No part that the detail model leaves out
    can be seen. **The cable schedule** (below) gives the rest of what was asked: each line's full route and length.

21. **What the cable schedule left open, routed (2026-11-15).** Chase, on the open items the new schedule listed: *"Yeah,
    go find a solution to all of those."* Each one now has a drawn route, its parts in the parts list and its line in the
    schedule:
    - **The charge arm's status rings had no supply.** The model said the safety cable fed them, and no route reached
      them (and a safety controller has no business lighting a status ring). Each ring is now lit by the drive of the
      joint it sits on, as a robot joint's own light is. J2: an M8 receptacle on the front of J2's rear bell (CHG-RRC2),
      wired inside the actuator to its drive board, and a 4.5 mm lead from its plug over into the left ring (CHG-RL2);
      the left ring passes the supply to the right one by a jumper in a 6.5 mm channel cored along the turret boss's top,
      under the rings (CHG-RJ2). The lead stands where nothing passes it: the upper arm's bridge goes by 156 mm out at the
      arm's own angle, the balancer stays on the +Z side, and the J2 boot runs within 30 mm of the arm's plane. The wrist
      ring wraps the socket that holds J6's rear bell, so a receptacle on the bell, through a hole in the socket, mates
      the ring's own plug (CHG-RRC6): no cable is in the open there. (J6's rear cover faces the wrist yoke 5 mm away, so
      a lead from a gland there had nowhere to go.) ASSUMPTION: each drive gives a 24 V output and a data line for its
      ring; the drive's maker confirms them. The safety cable now serves the scanner and the emergency stop only.
    - **The coolant and the air changed size at the riser.** The chains carried a 12 x 8 hose and an 8 x 6 tube, the
      boots an 8 mm and a 6 mm tube, and the schedule joined them with reducing couplings the model did not have. One 8 x
      6 tube each way and one 6 x 4 air tube now run from the cabinet to the head, through both chains and all 4 boots:
      the size the boot has room for beside its 2 braids. The chain keeps its size (the DC cores set it). The cost is
      the pump: at the connector's 2 L/min of 50 % glycol (the flow Phoenix Contact states for its liquid-cooled CCS
      cables, https://www.phoenixcontact.com/en-fr/products/dc-charging-cable-ev-t2hpcc-dc400a-80m50ecbk11r-1333722, read
      2026-11-15), a 6 mm bore loses about 0.6 bar each way over its length (laminar, at 3.7 mPa s), so the cooling unit
      must give 2 L/min against about 2 bar, where a cable-mounted unit gives 1.
    - **The 4 copper bars were not drawn and were not in the parts list.** They are drawn now, each where it runs. In
      the upper arm, 2 bars of 40 x 10 in their sleeves lie stacked on the back wall on 3 bonded insulators under
      screwed straps, each bent flatwise at its ends through a port to its box (CHG-BBUP, CHG-BBUN). The forearm swings
      past the elbow, so it takes 2 flexible conductors of 400 mm2 (OD 26, no bend under 80 mm) in 2 cleats, from a slot
      under its elbow box round the swing to a slot under its wrist-end box (CHG-FCFP, CHG-FCFN). Each box closes its
      port; the upper arm's are the openings its bar pack goes in by. The castings are the wash arms' too, so they have
      the same ports there, each closed by a plug moulded to it. Drawing them found the forearm's elbow box (CHG-PB4)
      INSIDE the casting, where no hand could reach it: its block was cut by the casting and the larger piece was kept.
      It now saddles the forearm's back, and its boot fitting is the standard one (CHG-BF3B is gone). The copper adds 11.4
      kg: J3's load margin is 1.22 (it was 1.27) and J2's 3.22 (3.46).
    - **The wash machine's side-knife gearmotors had no conduit.** Each one's 16 mm conduit (WSH-ECAL, WSH-ECAR) leaves
      the cable trunk's floor, drops through a sleeve in both decks over the motor, and turns into the motor's north face:
      the trunk lies on the top deck along the beam's middle line, and each motor hangs under the bottom deck 88 mm south
      of it, at the knife axis's end.
    - **The wash arms' pure water stopped in the pedestal.** It now runs up the arm through J1, J2 and J3 beside the joint
      cables (their bores, 18.8 and 23.5 mm, take the 10 mm cable and the 6 mm tube; J4's and J5's 11.7 mm take the
      cable alone), leaves the forearm by a bulkhead fitting in a plate in the side port the charge arm's wrist-end box
      uses (WSH-PPF, WSH-BHF), crosses J4 and J5 in a loop of 6 x 4 tube (WSH-PWLL, WSH-PWLR), and goes up the sensor
      bracket in a stainless tube (WSH-PST) to a new holder that carries the nozzle and feeds it (WSH-PNH). The nozzle had
      stood screwed into the bracket's 8 mm edge with no water reaching it.

22. **The charger cabinet drawn, wired and fed, and the schedule's last machine-side items routed (2026-11-15).** Chase:
    *"Yes, keep going. Also figure out the connection and wiring and CAD of the charging cabinets."*
    - **What the cabinet can be.** The twin draws one cabinet a post, 718 x 335 x 1,723 mm, and the depot is 30 posts of
      350 kW. No 350 kW converter fits in that box. ABB's Terra HP, the charger otto-q-core 0810 takes its efficiency
      from, makes 350 kW from one charge post of 2,458 x 590 x 425 mm and 2 power cabinets of 2,030 x 1,170 x 770 mm each
      (https://new.abb.com/ev-charging/products/car-charging/high-power-charging and the InCharge spec sheet 0810 cites,
      read through a web search on 2026-11-15). Its 2 power cabinets alone are about 20 times the twin's box. So the
      cabinet is drawn as the POST of a split charger (`cad/otto_cad/robots/charge_cabinet.py`): it fuses, switches,
      meters and watches the DC a power unit sends it, cools the connector and runs the arm. **The power unit, which turns
      the post's 480 V from its charger transformer into DC, is not drawn, and the twin's site plan has no place for 30 of
      them.** Where they stand is a site decision. Until it is made, the DC feed's length is not known, and the schedule
      lists that run open. (The same day finding 23 made each post a whole charger: the power unit had nowhere to stand.)
    - **The cabinet, as drawn.** A 100 mm plinth on 4 M12 anchors; a 2 mm sheet steel body with 2 doors on the car's side
      and a rain hood; a galvanised mounting plate on standoffs off the back wall; 2 gland plates in the floor. At the
      right, at the back, the DC column: the power unit's 4 cores (2 a pole, 1 x 185 mm2, ASSUMPTION) land on 2 input bars,
      and each pole runs through a 1,000 V DC fuse and a 500 A contactor, joined by copper links that lie flat on the
      terminals they join, with a barrier between the poles. At the front, 2 output blocks: the arm's 8 DC cores rise
      straight from the gland plate into them (4 a pole, at the 16.5 mm spacing they have in the chain), and each
      contactor's link comes forward into its block. At the left, 3 rows of rail devices (the auxiliary isolator, its
      breakers, a residual-current device and a surge arrester; 2 x 24 V and a 48 V supply, the insulation monitor and
      the DC meter; the charge controller, the safety controller and the network switch) and the earth bar. The cooling
      unit stands on the back wall across the middle: it draws air in through louvres in the doors and blows it out
      through slots in the back wall. The arm controller and the 2 servo drives for the rail and the cross-slide are at the
      top. Wiring ducts run up each side, across the top and over each row. The service-air block (filter, regulator and a
      lockable 3/2 valve) is on the right wall.
    - **Sizes.** The cooling unit is the size of Phoenix Contact's EV-HPC-PCU-01 for its liquid-cooled HPC cables: 534 x
      403 x 198 mm and 17.44 kg (RS Components' and Proax's listings, read 2026-11-15; the 3 figures are not labelled, so
      this file reads them as width, height and depth). It gives 2 L/min at 1 bar. This arm needs about 2 bar (finding 21),
      so the unit bought must have the larger pump. Every other device is drawn at a class size marked ASSUMPTION on its
      part, to be set from the maker's sheet when it is chosen.
    - **Every supply line now ends where it is bought by its drawn length.** The 1.5 m tail each line had in the envelope
      (ASSUMPTION) is gone. The 8 DC cores are drawn up into their output blocks (30 mm of conductor goes on into the
      clamp). The 2 coolant tubes are drawn round the DC column, 12 mm into push-in sockets on the cooling unit's side, and
      the air tube 12 mm into the air block's outlet. The arm's 5 small cables (the joint supply, the tool cable, the safety
      cable and the 2 servo cables) end at the gland plate. Their runs in the wiring ducts to their devices are planned
      (the schedule's 'duct'), not drawn one by one.
    - **What it takes from the site,** each drawn from the pad's underside up through a site shaft and its gland plate:
      the 4 DC feed cores to their lugs, the site's air to the air block, the auxiliary supply (5 x 6 mm2, ASSUMPTION:
      from the power unit's auxiliary output, as a split charger's post takes it) up into the isolator, the network into
      the left duct, and a 50 mm2 earth to the earth bar. Their runs from the power unit, the air main, the depot's switch
      and the site's earth are the site's: open on their lines until the site plan shows them.
    - **Drawing the cabinet found the arm's J2 boot in it.** The J2 flex link ran from the turret box's back to the upper
      arm box's back, 1,200 mm long and bulged backward, and at stow, unstow, approach and retract it hung up to 180 mm into
      the cabinet behind the arm. The cabinet was a reference envelope, so the clash check filed those overlaps as context
      and counted none (main's report holds 17 of them). No test compared the flex links with the cabinet: the yard's
      tests sample the depot model, and the boots are not in it. The link is now a side loop: both ends sit on the 2 boxes'
      +X faces, square to J2's axis, so J2 rolls the loop and never turns its ends. 900 mm bulged along +X, it bends no
      tighter than 209 mm over the CAD's poses (80 allowed) and keeps 182 mm off the cabinet. The turret box is 20 mm deeper
      so both boots' fittings sit square on its sides, and the upper arm box is 30 mm deeper so the J2 boot's fitting sits
      square on its side and clear of the arm's casting. Ends on the boxes' tops and backs, searched the same way, bent to 80
      mm or less at stow. `cadFlex.test.ts` now holds every flex link 20 mm off the cabinet's solid at every cycle pose and
      each fleet car's mate.
    - **The wash docks' feeds** run inside the dock posts now. The feed conduit comes up off the slab and into each post's
      outboard wall through a conduit gland (WSH-DKG), above the base plate. Inside, the rinse tube climbs the post's axis
      to a push-in socket under the top plate (WSH-DRS), and the nozzle screws down into it through the cup's floor. The
      signal cable climbs beside the tube and passes through the car-side wall straight into the signal's rear entry, which
      the signal covers. The lines never enter the track beam. The west post is the east one turned a half turn.
    - **The clean arm's link lines** are drawn. Each union brings its turning side out at its rotor's foot through an
      outlet collar (CLN-SOC): an M16 connector for the arm cable and a push-in port for the air tube. Each line runs along
      its link to the next union's body. In link 2 the lines leave through 2 glands in the cover, beside the duct, to 2 bosses
      on the J3 union. Only 9 mm of the J1 union's rotor stood inside link 1, so the rotor now reaches 22 mm deeper, and link
      1's duct runs 22 mm lower (6 mm over the link's bottom skin). Link 1's top cover also stopped 58 mm short of the
      opening in the link's top, which left a slot open over the J2 motor. It now closes the opening.
    - **The wash arms' lines were short by their run across the floor box.** From each duct's mouth in the box's floor to
      the box's gland, 60 to 211 mm a line, was in no piece. It is now a 'duct' piece on each line.
    - **Found and not changed:** both clean arm link covers hold their screws over the opening in the link's top skin,
      not over its rim, so those screws grip only the cover. Link 1's opening reaches z ±71 mm and its screws stand at
      ±62; link 2's reaches ±57 and its screws stand at ±52. Each cover laps the rim by 3 to 4 mm (link 1's rim is 14 mm
      wide, link 2's 13). The clash and contact checks pass the screws because they touch the cover. The fix is to widen
      the covers and put the screws on the rim, or to make the openings narrower. (Fixed in finding 23.)

23. **Each post is an all-in-one 350 kW charger, each feed is measured on the site plan, and the clean arm's cover screws
    grip the rim (2026-11-15).** Finding 22 drew the charger as a split charger's post and left its power unit's place to
    the site. Asked what was needed from him, Chase was put the one question: where should 30 posts' power electronics
    stand? He chose **"All-in-one posts"**.
    - **Why the power unit could not stand anywhere.** ABB's installation manual for the Terra HP 350 kW (Generation 3 UL,
      9AKK107992A6491-EN rev 005, read 2026-11-15) allows at most 60 m of cable from a power cabinet to its post (section
      12.16.4), and a post takes 2 power cabinets of 1,170 x 770 x 2,030 mm, 1,340 kg each, with 1,050 mm in front to open
      a door (sections 12.15 and 12.16.1). The transformer yard is 56 to 146 m of duct-bank route from the posts (measured below) and full, so from there every
      post but the nearest would be past the limit. The
      canopies have no free ground, and over the spine the cabinets would meet the OTTO-CLEAN ARM, whose shoulder hangs at
      3.42 m. So each post became a whole charger, fed with 480 V AC straight from its transformer: the one-line's own
      topology (otto-q-core 0810, posts at 480 V), with nothing between them.
    - **The outline is a bought all-in-one charger's.** ABB's UL Terra 360 is 2,215 x 1,210 x 764 mm and 848 kg (its UL
      data sheet, read through a web search on 2026-11-15). The twin's cabinet (`cabinetEnvelope.DCFC_CABINET_PU`) went from
      1.5 x 3.6 x 0.7u to 2.53 x 4.63 x 1.6u, and `CABINET_BACKSET_PU` from 1.35 to 1.8u, so its face toward the arm stands
      where it was measured: the arm's working space, its mount bridge and the pad's car-side edge did not move. The pad grew
      from 1.0 x 1.32 m to 1.5 x 1.75 m. Every test that drives a car, an arm or a column against it passed at the new size:
      the moving links and the fault beacon (`cabinetClearance.test.ts`, its one pinned number moved from 1.2494 to
      1.742 m), every recorded car (`structureClearance.replay.test.ts`), docking D and E, the 30- and 20-post motion tests,
      the canopy columns, no structure in any stall (`chargerBuild.test.ts`) and the flex links (`cadFlex.test.ts`).
      `npm run layout:verify` passed with the seed unchanged.
    - **The charger, as drawn** (`charge_cabinet.py`, rewritten). The arm's region did not move: its 16 lines rise where
      they did, into the same output blocks, the air block and the floor plate. Around it:
      - lower left, the AC input: the feed's 6 conductors on 3 phase bars, the main breaker over them (800 A frame, 600 A
        trip, ASSUMPTION; it is the charger's disconnect and locks open for work), and 3 copper risers up to a distribution
        block under the rack;
      - upper left, 12 power modules of 30 kW in a rack, 2 columns of 6 (226 x 84 x 437 mm and 15 kg each: a class size,
        ASSUMPTION). They take air in through the left door and blow it out through the back wall. Their DC leaves the
        rack's side on 2 terminals;
      - centre, the DC column, top down: 2 input bars, a fuse and a contactor a pole, the links, the barrier, and the 2
        output blocks, each now on its own insulating support (they hung on their links before);
      - centre left, the earth bar, a 3 kVA auxiliary transformer, its fuses and the AC surge arrester. The auxiliary
        supply that came from the power unit is gone: the charger feeds itself from its AC;
      - right, 5 rows of rail devices beside the right duct, a duct over each row, the service-air block on a strut; upper
        right, the connector's cooling unit on the back wall, its 2 sockets on its front. The coolant tubes now climb to
        1,700 mm to reach them.
    - **What it takes from the site:** the feed's 6 conductors (350 kcmil copper, 2 a phase, ASSUMPTION), its equipment
      ground (1/0 AWG), the pad's earth, the air, and the network on single-mode fibre, each drawn from the pad up. The 4 DC
      feed cores and the auxiliary supply are gone.
    - **Each post's feed is measured** (`src/lib/siteFeeders.ts`, held by `siteFeeders.test.ts`). One duct bank (a route
      ASSUMED for the civil design to set): from the transformer south under the yard's working room, west along its south
      fence, down the strip between the battery yard and the office, east under the forecourt, and down its canopy's spine
      to the post's pad. A conductor is bought by the route x 1.03 + 2.75 m (ASSUMPTION: its lie in the duct, the drops and
      the make-off). By post, from the transformer the engine's one-line names: **60.3 to 153.6 m a conductor**, 3,208 m
      over the 30 posts, so the depot's feeds take 22,457 m of conductor (6 a post and the ground). At full load, about
      448 A at 350 kW out (ASSUMPTION: 95 % efficient, power factor 0.99), the longest feed drops **1.50 %** of 480 V
      (copper at 75 °C from the annealed-copper standard, 0.1206 ohm/km a conductor with 2 % for the stranding; sources in
      `siteFeeders.ts`). The cadSpec writes every post's lengths into `cad/spec/robots.json`, and the schedule's lines quote
      them. **The network is fibre** because the farthest 7 posts are 102 to 123 m of cable from the office (where the depot's
      switch is assumed to stand), past a copper Ethernet channel's 100 m (ANSI/TIA-568).
    - **The schedule.** The charge arm's goes from 43 to 45 lines (the feed's 6 conductors and its ground replace the 4 DC
      feed cores and the auxiliary supply), from 185.3 to 189.1 m of route, from 199.9 to 203.5 m to order, and from 8
      open lines to 1, the air. Every supply line is 0.2 m longer (a DC core's order 8.5 to 8.8 m): the charger's middle,
      where its 16 lines rise, stands 215 mm further from the arm, so the feed trench under the pad is longer. The coolant
      tubes are 1.1 m longer (16.1 to 17.2 m to order), up to their sockets 1,700 mm up the charger. The charger itself is
      600.6 kg in 156 parts, class masses (a bought charger of this outline is 848 kg), and the charge arm as built goes
      from 1,158.75 to 1,616.39 kg.
    - **The clean arm's cover screws grip the rim.** Each cover was 20 mm narrower than its link, and its screws stood over
      the opening in the link's top skin (finding 22, found and not changed). Each cover is now 4 mm narrower than its link
      (166 and 136 mm, were 150 and 120), and its screws stand on the rim, the top skin's flange: z ±77 on link 1 (its
      opening reaches ±71), ±61.5 on link 2 (±57). Each of the 22 screws now goes into its link's skin as well as its cover
      (12 on link 1, 10 on link 2, measured at the stowed pose), and the clean arm's clash report counts 214 screws in
      tapped holes, against 194 on main.
    - **No product on screen.** The parts list is drawn in the Robotics tab, and last round's text named a contactor and a
      cooling unit by product, and a cable maker in a coolant note. Each now says "source in charge_cabinet.py" (or
      charge_arm.py), where the names and their links stay, beside the claim.
    - **Not verified:** the charger's inside is a layout at a bought charger's outline, not that charger's inside: the
      modules, the breaker and the devices are class sizes, and the panel wiring is the maker's. The duct bank's route, the
      office as the network switch's place, the allowances and the feed's conductor size are assumptions, each stated. The
      air main is still not on the site plan, so the air is the one open line. (The next day finding 24 made the head
      electric: the air went, and nothing is open.)

24. **The charge arm's head is electric, and one compressor feeds the depot (2026-11-16).** Finding 23 left one line open,
    the charger's air, because no compressor stood on the site plan. Asked what the air was for, the answer was 3 things: the
    charge arm's head (its 2 plunge cylinders and the pin that locks the connector's float), the clean arms' air knives, and a
    service coupling on each wash machine's beam that no tool uses. Recommended: make the charge arm's head electric and keep
    the air knives, with one compressor in the service building. Chase: *"Okay I like your recommendation. Go build. And
    test it."*
    - **The head.** Each plunge actuator is a 24 V linear actuator with a holding brake (`CHG-HPC`), drawn 32 mm across where
      the 20 mm cylinder stood and 1.1 kg where it was 0.6 (a class size, ASSUMPTION). The float lock is a 24 V pin that a
      spring holds locked with the power off. The tool cable (`CHG-LTL`) powers them. The load check moved a little: J3's
      margin 1.22 to 1.19 (618 N·m against its gear's 738), J2's 3.22 to 3.18.
    - **The actuator's force, from the connector maker's sheet.** Each plunge actuator holds its connector forward while
      the arm pushes the connector in, so it must hold the insertion force. A liquid-cooled high-power CCS1 connector takes
      less than 100 N to insert or withdraw (Amphenol, EXCEL|MATE HPC CCS1 technical characteristics: "Insertion /
      withdrawal force < 100N", https://www.amphenol.co.jp/military/catalog/CCS1.pdf, read 2026-11-16; the normative
      limits are SAE J1772's and IEC 62196-3's, not read). So the parts list asks for an actuator that holds at least
      100 N (`CHG-HPC`, its `force`). NACS is assumed the same.
    - **What the clash check found in it.** Each connector body slides over its actuator in a bore, and the bore was still
      the old cylinder's (radius 10.4 mm). The first check of the wider actuator found each actuator through its own
      connector body, 52,762 mm3 each, at all 34 poses: exactly π x (16² - 10.4²) x the actuator's 113.6 mm. The bore is
      now 16.4 mm, the same 0.4 mm clear as before.
    - **What went:** the 6 x 4 air tube from the cabinet to the head, through both chains and all 4 boots; the charger's
      service-air block, its 2 fittings and its strut; and the site's air tube with its gland plate entry. The charge arm's
      schedule goes from 45 to 43 lines, from 189.1 to 173.5 m of route and 203.5 to 187.0 m to order, and has **no open
      line**. The arm as built goes from 1,616.39 to 1,592.65 kg (the strut was drawn as a solid steel bar, 22.8 kg).
    - **The plant** (`sitePlan.AIR_PLANT`): a 3.5 x 4.0 m room in the ops building's office block, at its south-east corner
      against service bay 1's wall, for a compressor, a dryer and a receiver (ASSUMPTION: the room's size and the machines).
      The service bays take shop air through the wall they share. It is inside the building, so the yard does not draw it.
    - **The main** (`src/lib/siteAir.ts`, held by `siteAir.test.ts`): out through the building's south wall and under the
      forecourt, to each canopy's north end and up its first column to the canopy's own air main (5.6 m above the deck),
      and to the wash hall's corner. By the route x 1.03 and a 6.4 m rise at a canopy (ASSUMPTION): **20.1, 39.6 and 62.7 m**
      to canopies A, B and C, and **32.2 m** to the wash hall. If all 30 air knives blew at once (150 L/min each, the clean
      arm's own ASSUMPTION) they would take 4.5 m3/min of free air, so the plant is of the 5 m3/min class at 7 bar: a class,
      not a sized machine. The cadSpec writes the mains into `cad/spec/robots.json` (`site`), and the clean arm's air drop
      and the wash machine's air line quote them; the canopy main's text and the wash coupling's now name the compressor.
    - **What still said air.** Reading the arm's texts again after the build found 2 parts that still named it: the wrist
      link (`CHG-FL4`) said it carried "the tool's signals and air", and the pad's site shaft "the network and the air".
      Both now say what they carry, and `cadCables.test.ts` holds every part the air passed through to no mention of it
      (the charger's own cooling air is not this). The chains' texts, which the parts list does not show, are fixed too,
      and so is the head's row in `CHARGE-ARM-REACH.md`.
    - **Checked** (only the charge arm's model changed; the clean arm's and the wash machine's digests did not, so their
      reports still describe them): after the bores were opened, the clash check at all 34 poses measured 104,306 pairs
      with 0 clashes and 0 loose groups, and the line-end check found 30 rigid lines (2 fewer, the 2 air tubes) with 0
      open ends. `armFleetClearance` holds the wider actuators clear of every vehicle's body at its mate, and the yard and
      detail tests pass on the rebuilt files.
    - **Not verified:** the plant room's size and place, the main's route and its allowances are assumptions, each stated.
      The actuator's size and mass are a class, not a chosen part, and NACS's insertion force is assumed to be CCS1's. The
      clean arms' vacuum still comes from a producer on each canopy (their CAD's canopy plant), which the site plan does
      not place either. (The same day finding 25 placed it.)

25. **Each fast-charger canopy's plant is placed, and the clean arm's last 2 open lines are measured (2026-11-16).** After
    finding 24 the only open items in the 3 robots' schedules were the clean arm's supply cable (`CLN-SPW`) and network
    cable (`CLN-SNW`). Their run from the canopy's board ended "add it from the site's layout", and the board was on no
    plan, as the clean arms' vacuum producer was not. Chase: *"Sounds great. Yeah just keep going."*
    - **The plant** (`sitePlan.CANOPY_PLANT`, `canopyPlants()`): under each fast-charger canopy's south end, either side of
      its last spine column, where nothing else stands: every car, charger and rail bed ends by plan y 153.1, and the
      column is at 162.25. West of the column is the board, its doors to the north: the 10 arms' breakers, the vacuum
      producer's supply and the canopy's network switch (ASSUMPTION: 1.2 x 0.5 x 2.0 m). East of it is the vacuum producer,
      with its separator, filter and dirt bin in one acoustic enclosure (ASSUMPTION: 2.2 x 1.3 x 1.9 m, a class size for
      about 3 kW per working arm). It follows the charger build: canopy A as built, A and B in the 20-post build, all 3 in
      the 30-post build.
    - **Held clear** (`siteCanopy.test.ts`): under its own roof and off the column's plinth; at least 0.24 m from every
      parked car, charger and rail bed in all 3 builds; 1 m clear in front of the board (ASSUMPTION: the site's
      electrical design sets the working space); 2.1 m from the light pole past each canopy's end; and out of every clean
      arm's reach. It is in the structure set, so the replay drives every recorded car against it
      (`structureClearance.replay.test.ts`). `armColumnClearance.test.ts` holds every part of the OTTO-CHARGE ARM, at every
      pose, 0.05 m off it, and the least it measured was 3.05 m.
    - **Each arm's cables** (`src/lib/siteCanopy.ts`): out of the board's top and up a cable ladder on the last column's
      west face to the canopy's cable tray (5.69 m up, 50 mm over the arm headers). Then across the column's rafter to the
      tray on the arm's side, and north along it to the arm's drop, where the CAD's conduit takes over. By the route x 1.03,
      the 3.68 m rise and a tail in the board (ASSUMPTION): **18.6 to 46.9 m** a supply cable and **19.1 to 47.4 m** a
      network cable, 327.5 and 332.5 m for a canopy's 10 arms. The longest network run is well inside a twisted-pair
      channel's 90 m of fixed cable, and the longest supply drops 0.46 % of 480 V at the arm's 2.4 kW. The clean arm's
      schedule quotes them by arm, and **no robot has an open line**: `cadCables.test.ts` holds all 3 at none.
    - **The board's feed** comes from TX-AUX, the one-line's unit for the battery, the building and the solar. The arms and
      their producers are the depot's own plant, not charging, so they stay off the charger transformers. The feed runs
      south in the battery yard and east along its south fence to the strip, then on in the charger feeds' duct bank to the
      canopy's spine and the board (ASSUMPTION: the civil design sets the route). Each board carries 54 kW: 10 arms of 2.4 kW
      and their producer at 3 kW an arm, all at once, at 480 V and power factor 0.9 (ASSUMPTION). A conductor is **100.0,
      131.5 and 163.3 m** to boards A, B and C (117.0 and 140.2 m to A and B until those canopies moved west on
      2026-12-03). 2 AWG copper keeps the farthest drop at 2.70 % (1.66 % and 2.18 % for the others; 2.89 % at board C
      with the arrival arch it also feeds and 2.33 % at board B with the exit arch, below), worked with the copper resistance `siteFeeders.ts` sources; the site's cable calculation sets the size and
      checks its ampacity.
    - **Board C also feeds the arrival inspection arch** (2026-12-01, `siteArch.ts`): a 3-phase branch to the arch's
      pedestal adds 4.12 kVA (ASSUMPTION), counted in phase with the board's own load as an upper bound. Board C's drop
      goes from 2.70 % to 2.89 % and the feed stays 2 AWG. The arch is bought, so it has no CAD here; its site interface
      is in `cad/spec/robots.json` under `site.arrivalArch`.
    - **Board B feeds the exit inspection arch** (2026-12-04, `siteArch.exitArchFeed`): the same 4.12 kVA branch to the
      exit arch's pedestal, south of its east leg, 37.8 m of 3 x 14 AWG on a 33.8 m route, with a 1.01 % drop at the arch
      transformer's full primary current. The code takes the board nearest the pedestal. That was board A (24.2 m) until
      canopies A and B moved west on 2026-12-03, and is board B since. Board B's drop goes from 2.18 % to 2.33 % and the
      feed stays 2 AWG. Its site interface is in `cad/spec/robots.json` under `site.exitArch`.
    - **Its network:** single-mode fibre from the office's switch in the same duct bank, as each post's is: 64.5, 96.0 and
      127.8 m, the last past a copper channel's 100 m.
    - **The vacuum main:** from the producer's top up the column's east face (3.84 m), across the rafter to both sides, and
      north over the headers to the farthest arms: **84.0 m** for each canopy, DN 100 (the clean arm CAD's ASSUMPTION; the
      plant is not sized here).
    - **In the yard:** each canopy with clean arms draws its plant (`SolarCanopy.tsx`): the board and the producer on
      their pads, the cable ladder up the column into the spine tray, and the vacuum riser. The 2D plan draws both units.
    - **Checked:** the clean arm's model did not change, because only its texts did: its digest is still
      `c0212a42d65e5838`, so its clash and line-end reports still hold. The charge arm and the wash machine were not
      rebuilt.
    - **Not verified:** the plant's sizes and places, every route and allowance, the loads and the power factor are
      assumptions, each stated. The engine's one-line (otto-q-core 0810) lists the battery, the building and the solar
      under TX-AUX, and not the canopy boards: that is for the engine to add. The trays and mains along each side of a
      canopy are measured, not drawn: the yard draws none of the canopy's overhead lines, and the clean arm CAD draws them
      only as reference parts, for context.

26. **The clean arm gets its eyes: a cabin vision pod on the wand (2026-11-19).** Chase: *"the ultimate goal is to have
    actual cameras attached to the robotic arms in a real depot with real autonomous vehicles ... each visual part and
    electrical or sub component detail that we could theoretically begin sourcing in building from day one."* The clean
    arm reaches into cabins and had no sensor at all (`docs/ROBOT-VISION.md` has the design and the reasons).
    - **Where it fits was measured before it was drawn.** The first plan put it on the wrist fork. Over every pose of the
      generic cycle and of each fleet vehicle's program, both flanks, the arm keeps 0.10 m off a car at the wrist only
      within about 90 mm of the mast's axis, whatever the heading, and the fork reaches 81 mm: no room. Under the base
      tube, up to 150 mm from the pivot, everything stays outside the car with 0.04 m or more, against the 0.03 m the
      wand is held to. The wand drive is on the tube's top, so the pod hangs below it.
    - **What it is:** a die-cast housing (`CLN-VPH`, IP67) on a saddle bonded to the tube (`CLN-VSD`, 4 screws into
      bosses in the housing); in it 2 global-shutter cameras 55 mm apart (`CLN-VCM`), a time-of-flight module with its
      own IR light (`CLN-VTF`), a 60 GHz radar with its antenna 7.4 mm behind a 3.0 mm black
      polycarbonate radome (`CLN-VRD`, `CLN-VRW`), a vision board whose processor gives its heat to the back wall
      through a thermal pad (`CLN-VPB`, `CLN-VSC`, `CLN-VTP`), an EtherCAT and power board (`CLN-VEB`), a coated glass
      window on a gasket (`CLN-VWN`, `CLN-VGK`), 2 M8 connectors and a vent. Its place is the twin's
      (`cleanArmSpec.visionPod`), so the CAD and the fleet test read one set of numbers.
    - **How deep it may be is set by the arm at rest.** Parked, the wand is level and the pod hangs lowest. A first draft
      with an 850 nm light board over the cameras was 21.5 mm deeper and stood 0.085 m over the Ojai's roof lidar (2.04 m),
      under the 0.10 m `fleetEnvelope.test.ts` holds. The light board went: the light ring at the wand's tip lights the
      cabin for the cameras (`CLN-NRG` said so before there was a camera), and the depth module has its own IR light. The
      pod is now one row deep (2 cameras and the depth module over the radar) and stands 0.106 m over it.
    - **Its 2 lines are in the schedule, and one closes a gap.** The clock spring's turning lead leaves the hub through
      a gland (`CLN-WCG`) to the pod (`CLN-VPL`), and the pod passes 48 V and the EtherCAT line on to the wand drive
      through a right-angle plug that keeps the cable close to its side (`CLN-VPD`, `CLN-VRA`). Before this no line in
      the schedule reached the wand drive.
    - **Held by:** `cadYard.test.ts` (the pod as drawn, against the generic car and its doors: 0.041 m and 0.217 m at
      the closest, held to 0.03 m, the wand's margin; `WAND_SUBS` carries `VISION`), `cleanArmFleet.test.ts` (the
      pod's box and its drive line against each vehicle's own body, doors and sensors: 0.169 m or more from the body,
      0.116 m or more from a door leaf, 0.170 m or more from a sensor, never inside) and `fleetEnvelope.test.ts` (the
      arm at rest 0.106 m over the Ojai's lidar). The capsule model the program
      generator uses does not carry the pod, so a future vehicle's program could break it: that test is what would say so.
    - **Checked:** the build, 276 placements to 303 (130 unique parts to 151), 376.38 kg to 376.95 kg; the clash check,
      42 poses, 0 clashes, 0 floating groups; 21 rigid lines, 0 open ends; model digest `c74855aee828c33e`. The pod adds
      about 1 N m at J4, under 1 % of its continuous torque.
    - **Not verified:** every part is a class part with its source or marked ASSUMPTION (`cad/SOURCES.md`); the views the
      cameras and the radar get through a door are not rendered in the twin; the pictures' throughput on the EtherCAT
      line is assumed. The guards around it are a design for Chase to approve, not drawn: a safety controller per canopy
      (the stall's scanner cannot see the car's far side) and interlocked doors with a safety radar in the wash bays.

27. **The wash bays get their guard, with the doors open (2026-11-23).** Chase, 2026-11-22: *"Definitely do not want doors
    to close in a wash bay ... I dont really want too much lidar or radar ... if radar or something like that is absolutley
    necessary, then that's fine."* The wash machine had a safety relay and no sensor feeding it.
    - **What it is (subsystem `GUARD`):** on the wall east of each mouth, a guard station: a stainless box (`WSH-GBX`), a
      60 GHz safety radar beside the opening (`WSH-GRD`), an emergency stop on the box and one on the wall's outer face
      (`WSH-GEH`, `WSH-GEM`, joined through the wall by `WSH-GNP`). Over the exit station, the bay's overview camera
      (`WSH-GCM`) at 3.95 m. Per bay: 2 radars, 4 emergency stops, 1 camera.
    - **Why radar here and nowhere else as a guard:** spray and mist give a camera or a laser false stops, and with the
      doors open something certified must stop the gantry and the arms when a person walks in. The radar's fields are
      muted while the machine is home and the signal is green. It needs its maker's approval for this spray: not confirmed.
    - **Where the cables go:** nothing may stand on a side wall (an end bay's wall is 48 mm from the trolleys) or on the
      floor. So 2 ducts are cast in the slab: from the detail arm cabinet, which holds the radar controller, under the
      exit's threshold to the north station (`WSH-GDN`, 2 cables), and from there along the bay's east edge to the south
      station (`WSH-GDS`). The west pier at the exit is full (the service panel), so both stations stand on the east side.
    - **In the schedule:** 7 lines (`WSH-GLN`, `WSH-GLS`, `WSH-GLC`, the 2 radar leads, the 2 outside emergency stop leads),
      each in a drawn conduit or duct. 38.9 m of route in all, 43.0 m to order.
    - **Checked:** the build, 2,835 placements to 2,873 (320 unique parts to 333), 6,046.0 kg to 6,075.6 kg; the clash
      check, 37 poses, 0 clashes, 0 floating groups; 67 rigid lines, 0 open ends; model digest `609b0a7105e08809`;
      `cadYard.test.ts` (inside every bay's walls, a car driving through clears every part).
    - **Not verified:** the radar's size, height and field are class figures (`cad/SOURCES.md`); its coverage of the mouth
      is not computed; the twin does not yet stop a machine for a person, because it has no people.

28. **The charger's back gets a safety scanner, because the riser's cannot see the next car (2026-11-30).** Building the
    charging halls' guard in the twin (`src/lib/canopyGuard.ts`) found that the riser's scanner (`CHG-SCN`) faces its own
    car, and its own charger stands between it and the next car's far side, where only that car's clean arm works: 0 of 9
    sight lines clear. The design approved on 2026-11-22 had counted on it (`docs/ROBOT-VISION.md` section 2).
    - **What it is (subsystem `SAFETY`):** a second scanner of the same kind and outline (`CHG-SCB`), on the charger's
      back wall at knee height, its window 0.41 m over the floor, under the exhaust slots (the lowest is 1.47 m over the pad),
      0.31 m off the charger's middle beside the right wiring duct. Its cable (`CHG-LSB`, M12, 8 pole, OD 7 mm) drops
      40 mm off the back wall, passes through a hole in the plinth, runs under the floor and rises through a new entry in
      the right gland plate, then runs planned in the ducts to the safety controller (`CHG-CSF`).
    - **Its stop crosses stalls.** It guards the NEXT car's far side, so a person in its field stops that car's clean arm,
      through the canopy's safety controller in the canopy's board. That link is the site's and is not in this schedule
      (`canopySafetyFields`: 24 of 60 fields cross cabinets).
    - **Found by the clash check, fixed before it was kept:** the cable first dropped 15 mm off the wall, and its bend
      into the plinth was not finished at the wall: it crossed the plinth's hole 2 to 7 mm off its middle (44.9 mm3 in the
      plinth). It now drops 40 mm off the wall and crosses square.
    - **Checked:** the build, 1,231 placements to 1,233 (339 unique parts to 341), 1,592.65 kg to 1,593.38 kg; the
      scanner 0.71 kg, the riser scanner's own shape; the cable schedule 43 lines to 44 (173.5 m of route to 175.2 m, 187.0 m to order to 188.9 m); the clash check, 34 poses, 0 clashes, 0 floating groups; 31 rigid lines, 0 open ends; model digest `5d92e71fae0e0143`; the twin's coverage holds with the scanner at the charger's middle or 0.31 m either side (`canopyGuard.test.ts`).
    - **Not verified:** the scanner's size and field are class figures, as the riser's; whether the charger's maker
      allows a part on its back wall; the canopy board's controller is not drawn in any CAD.

29. **The canopy safety controller is in the site model, and its 2 cables are in the arms' schedules (2026-12-04).**
    Finding 28 left the stop that crosses stalls with no cable: a person in a cabinet-back scanner's field must stop the
    NEXT car's clean arm, and nothing joined that cabinet to that arm. Parked item C (otto-q-core `BUILD_QUEUE.md`).
    - **Where it stands (`src/lib/siteGuard.ts`):** one safety controller in each fast-charger canopy's board, rated SIL 3
      and PL e (ASSUMPTION: a class, not a model). It is joined to its canopy's 10 charger cabinets, 10 clean arms and 2
      row-end scanners, and to no other canopy's. 10 links of its 16, 20 safe outputs of its 24, 4 safe inputs of its 8.
    - **To each charger cabinet: a safety link (`CHG-SLK`, charge arm schedule).** Industrial Cat 6A, shielded, from the
      board under the slab along the canopy's spine to the cabinet, up through its gland plate and planned in its ducts
      to its own safety controller (`CHG-CSF`). It carries a functional safety profile over Ethernet: IEC 61784-3
      (consolidated edition 4.1, 2024-04) defines such profiles with the black channel of IEC 61508, so the cable and
      switches are not safety parts and the safety layer in each end is (https://webstore.iec.ch/en/publication/61165,
      read 2026-12-04). It carries the riser scanner, the cabinet-back scanner and the emergency stop up. Nothing comes
      down it that stops a charge arm: only its own riser scanner does, in its own cabinet. 10.7 to 47.8 m by post, each
      under a twisted-pair channel's 90 m.
    - **To each clean arm: a stop cable (`CLN-SST`, clean arm schedule).** 4 x 0.75 mm2, shielded: 2 safe output channels
      to the safety relay in the arm's supply enclosure (`CLN-ENC`), because a relay takes wired channels, not a profile.
      It runs beside the arm's network cable, up the canopy's last spine column and along the tray: 18.6 to 46.9 m by arm.
    - **To each row-end scanner: a scanner cable** from its post under the slab to the board, 12.3 to 44.2 m. It stands on
      a post, not on a cabinet, so the board is the nearest controller. It is the site's cable and in no robot's schedule.
    - **Every guard field has a stop path.** All 60 of `canopySafetyFields` are traced cable by cable
      (`siteGuard.test.ts`). The 24 that cross stalls travel the scanner's lead in one cabinet, that cabinet's safety
      link, the controller, and the next stall's stop cable: 36.9 to 87.1 m of site cable each. Each post's and each
      arm's length is in `cad/spec/robots.json` (`site.canopySafety`), and the 2 schedules' notes quote the ranges.
    - **Found while building, fixed before it was kept:** the stop cable first went down the network cable's conduit as
      sized for one cable (trade size 1/2): 2 cables of 8 mm fill 55 % of its bore, against the 31 % the fill rule allows
      2 (NEC chapter 9, table 1, as this CAD already cites it). The network drop is now trade size 3/4, filled to 31 %
      (`_conduit_for` takes the cables it holds).
    - **Checked:** the charge arm's GLB is unchanged (digest `5d92e71fae0e0143`); its schedule 44 lines to 45 (175.2 m
      of route to 176.5 m, 188.9 m to order to 190.4 m). The clean arm's build 376.95 kg to 377.27 kg (the larger
      conduit); its schedule 18 lines to 19 (12.7 m to 13.4 m, 16.4 m to 17.4 m); the clash check, 42 poses, 0 clashes,
      0 floating groups; 21 rigid lines, 0 open ends; model digest `a28cc5ac65fc67c1`.
    - **Not verified:** the controller's class figures, the 2 cables' sizes and the routes are assumptions; the site's
      electrical design sets them. The controller is not drawn in any CAD: the canopy's board is not a robot. The twin
      does not stop a robot for a person, because it has no people.

The audit also found the wash machine's tools fed by rigid pipes that could not follow them. They now have flexible
lines that do (below). (The wands' vacuum units and the side brushes' chains it added went with finding 17.)

None of these changes the twin's kinematics, timings or the engine. The depot now draws the CAD, so each is in the
yard as designed.

## The service lines: power, signal, coolant, vacuum, water and air

Every robot needs power, a network and its media at its tool, and every line that crosses a moving joint must move
with it. A rigid part moves with its node; a line that runs from one node to another cannot, because its shape
changes with the pose. So the CAD gives each line what does not change, and the shape is solved at each pose
(`cad/otto_cad/flex.py`):

| kind | what it is | its rule | its checks |
|---|---|---|---|
| loop | a cable or hose between 2 anchors | a fixed length, or a take-up's share of the chord; 2 cubics through a middle point, or one cubic for a long span | its tightest bend against its minimum radius; never pulled straight |
| stretch | a cable on a spring reel, a coiled cable, a bellows duct | a straight run whose length follows its anchors | its length within the reel's or coil's range |
| chain | an energy chain on a linear axis | a fixed run, a 180 degree bend, a moving run | its travel within the chain's links |

The clash check places every line at every pose as a solid (a tube, a coil's envelope, a duct's box, a chain's links)
against every part. The GLB carries each line (its root's `extras.flex`, in metres) and the CAD's own solution at a
few poses (`extras.flexCheck`). `src/lib/robotics/flexLines.ts` solves the lines exactly as flex.py does, and
`flexMesh.ts` draws them: the Robotics tab bends them with the joints (a selected line lights up), and the yard draws
every robot's lines, one merged draw per material per robot kind, re-solved only when that robot moves.
`cadFlex.test.ts` holds the 2 solvers to the same points (within 0.5 mm) and sweeps each robot's whole duty cycle.

**OTTO-CHARGE ARM.** Every line comes from the DC cabinet beside the bed (finding 19): 8 DC cores of 50 mm2, 4 a
pole; 2 coolant tubes; and 5 cables, for the joints, the tool, the safety circuit and the 2 servo motors
of the base. They leave the cabinet through a gland plate in its floor, drop through a shaft in the pad, and run in a
lined trench in the slab, under a flush checker plate, to the cable channel between the bed's beams. There each turns
onto its own lane and enters the cable chain at its fixed end, under the bed's middle. The chain's bend rolls along the
channel as the carriage moves. Cover plates close the channel flush with the deck, and a driver on the carriage runs
in the 60 mm slot between them, closed by 2 brush strips. The lines rise inside the driver into a second chain, on a
tray at the carriage plate's edge, which follows the cross-slide, and a duct on the saddle takes them into the riser.
The 2 servo cables leave the driver in conduits, one to each motor of the base. Both chains are the same: 137 x 42 mm
inside, 163 x 64 outside, bend radius 125 mm (the DC core may bend on 112.5). In the riser a terminal box joins each
pole's 4 cores to the arm's copper bars, and the bars and the booted links carry the current to the connector (finding
16). The joints' cable goes up through J1 to J5's hollow shafts. The tool's cable and the 2 coolant tubes run with the
bars and through each boot. No air reaches the arm: its head is electric (finding 24).

**OTTO-CLEAN ARM.** The power and the network: from the canopy's board, up its last spine column and along the canopy's
cable tray (finding 25), then down from the tray, each in its own conduit, to a supply
enclosure on the drop column, 4.25 m up, which holds the controller, the power supplies, the J1 drive and the safety
relay, with a lockable isolator on its door (finding 19). A motor cable runs from it to the J1 gearmotor, and a second
cable goes in through the column wall to the J1 union, whose slip ring feeds the rest of the arm. The disconnect a
person reaches from the ground is the arm's breaker in the canopy's board, which stands at grade under the canopy's south
end with the canopy's vacuum producer (finding 25). The vacuum: a branch from the canopy's
vacuum main through a gate valve, in through the column wall and down to J1; a rotary union at J1, J2 and J3 (findings
5 and 10), a duct in each link, the mast stages, a passage through the wrist fork, the swivel on the fork, the hub and
the wand's tubes to the nozzle. The air: a drop from the canopy's air main to a service unit on the column (a lockable
shut-off valve and a filter regulator), then a 6 mm line to J1. The canopy's main is fed from the depot's one compressor,
in the service building (finding 24). Past J1, the air and the signals: through the same
unions; down the mast from a spring reel on
its outer stage (the line runs 0.65 to 1.95 m over the cycle); across J4 in a clock spring and a passage in the swivel
(finding 12); along the wand on a reel in its drive (0.06 to 0.94 m); and a loop of air line across the nozzle joint
(tightest bend 32 mm against 30, 22 mm clear, searched over the cycle).

**OTTO-WASH.** The building hands every line over at a service panel on the north wall, beside the exit door: a
lockable isolator, the detail arms' drive cabinet, and a shut-off valve for each of the 5 media (finding 19). Every
line drops to a pull box at the wall's foot and runs in a duct cast into the slab. 3 ducts (power, network, media)
end in a pit at the north end of the drag chain's trench, and a closed tray on the trench floor takes the 6 lines to
the chain's fixed end at mid travel, through a strain relief block. Power, network, water, 2 chemicals and air then
ride the drag chain in its covered trench to the moving machine (finding 13; its bend travels 3.68 m either way, the
full 7.37 m of the machine's travel). The chain is 125 x 42 mm inside and 151 x 64 outside, bend radius 200 mm. A
driver duct through the cover's slot joins its moving end to an arm on the west trolley. The supply cable and the
network cable go up a conduit on the leg to the control cabinet, and the water, the chemicals and the air go up a
closed duct, through the beam, to the valve manifold. The air is for service only, at a coupling on the beam, and comes
from the depot's one compressor (finding 24). From the cabinet a cable trunk runs through the beam and along
its top, with a conduit to each motor, the valves, the beacon and the stop light. Each detail arm's carriage has its
own cable chain beside its track (57 x 26 mm inside, 74 x 35 outside, bend radius 100 mm), fed from a floor box at the
chain's fixed end by 3 more ducts in the slab: power, data and pure water. On the machine: a concertina duct from the
top knife's blower (0.26 to 2.26 m as the knife moves) and a flexible duct loop to each side knife (tightest bend 337 mm
against 280). The brushes, the vacuum wands and their reels and chains went with finding 17.

Each line's minimum bend radius, mass and standard are in the bill of materials and `cad/SOURCES.md`.

## The cable schedule

Chase, 2026-11-15: *"I know the exact pieces and length of certain cables and exact routing of electrical wire and
distances of machinery and parts that I will need."* The parts list counts a line only in the pieces the CAD draws. A
DC core read `D 15 x 1822` there, its piece in the feed trench. From the cabinet to the riser's terminal box the 8
cores run 7.29 to 7.53 m, by their lanes (7.94 to 8.31 m since finding 22 drew them up into their output blocks). Bought from the parts list, they would have been cut short. **The cable schedule lists each cable, hose and tube
once, from the device it leaves to the one it reaches, with each piece of its route** (`cad/otto_cad/cables.py`: each
robot's builder declares its lines, and `cables.finish` completes and checks them). The build writes it into each parts
list (`cables`) and as `public/cad/<robot>.cables.csv`. The Robotics tab lists it in the robot's overview, and each part
that is a piece of a line names that line in its card ("in the cable schedule").

How the length of each piece is known:

| piece | its length |
|---|---|
| drawn | the line is drawn there as its own solid: its drawn centreline |
| conduit | in a drawn conduit, tube or pipe: the conduit's centreline |
| chain | in a cable chain, in its own lane: links x pitch - pi x v, the same at every pose |
| boot | in a moving boot: the boot's length, and the slack that its worst bend over the twin's poses asks of a line at its wall |
| reel | on a spring reel: what the reel holds (its range in use over the twin's poses is given) |
| loop | a free loop of fixed length |
| duct | through a duct, a box or a hollow link that the CAD draws without the lines in it: a planned route through it, its corners on the line's own bend radius, +/- what its place in the duct can change (half the inside width at each turn) |
| arm | inside the arm where no duct is drawn: a planned route between 2 points of the model, +/- its dressing |
| site | outside the machine: what the model shows, and the rest is the site's |

A line's **order length** is its route, its tolerance and its 2 tails (the length to make it off inside the box or the
cabinet at each end, with the basis given), rounded up to 0.1 m. The build stops on a piece in a part the model does
not have, or a bend tighter than its line allows.

| robot | lines | route | to order |
|---|---|---|---|
| OTTO-CHARGE ARM | 43 (34, and the charger's 9 site feeds: findings 23 and 24) | 173.5 m | 187.0 m |
| OTTO-CLEAN ARM | 16 | 12.5 m | 16.0 m |
| OTTO-WASH | 54 | 379.5 m | 411.3 m |

The charge arm's route grew because each supply line's run inside the cabinet is now in its route, where it used to be
a 1.5 m tail (finding 22), and because the charger grew deeper and taller (finding 23). A DC core's order went from 9.4
to 8.5 m and then 8.8 m; the coolant tubes' to 17.2 m, up to their sockets 1,700 mm up the charger. Each site feed's run
in the depot's duct bank is the site's and is not in a robot's total: its notes quote it by post (60.3 to 153.6 m a
conductor of the 480 V feed, measured on the site plan in `src/lib/siteFeeders.ts`). So is each clean arm's supply and
network run from its canopy's board: its notes quote it by arm (18.6 to 46.9 m and 19.1 to 47.4 m, measured in
`src/lib/siteCanopy.ts`: finding 25).

**What it found** (each listed as an open item on its line, and each routed since: findings 21 and 22): the charge arm's
status rings had no supply; its coolant and air changed size at the riser; its 4 copper bars were not drawn; the wash
machine's side-knife gearmotors had no conduit; the wash arms' pure water stopped in the pedestal; the wash docks' feeds
stopped at the posts; the clean arm's link lines were not drawn; the charge arm's cabinet was an envelope with a 1.5 m
guess in it for every line.

**It lists nothing as open** since finding 25, on any of the 3 robots, and `cadCables.test.ts` holds each at none. The
charge arm's 9 site feeds (the 480 V feed's 6 conductors, its ground, the pad's earth and the network fibre) are drawn
from the pad up, their runs in the duct bank are measured by post (finding 23), and since finding 24 it takes no air. The
clean arm's supply and network cables run from its canopy's board, now on the site plan, and their runs are measured by
arm (finding 25).

## The CAD in the yard

The depot's 3D view draws every OTTO-CHARGE ARM, OTTO-CLEAN ARM and OTTO-WASH from its CAD, in place of the simple
procedural robots it drew before. The build writes a **depot model** of each robot beside the full one
(`public/cad/<robot>.depot.glb`, `glb.py`): only the parts you can see from the yard (no fasteners, bearings, seals or
parts inside the actuators, nothing under 30 mm), tessellated coarse, a few simplified to their outline. 0.54, 0.40
and 0.33 MB; 23,760, 15,156 and 9,618 triangles in their meshes.

- **Instanced.** `cadDepot.ts` cuts the model into rigid segments (the robot's root, everything each CAD joint carries,
  each turning brush) and merges each segment's meshes per material. Each (segment, material, shadow) group is one
  instanced mesh for every robot of the kind (`instancedFleet.ts`, the code the procedural arms already used): the
  charge arms are 50 draws (10 cast shadows), the clean arms 49 (14), the wash machines 61 (35), whatever their number.
  Each robot is 24,900, 14,200 and 17,500 triangles as drawn, where the procedural arms were 6,600 and 3,400: at the
  twin depot's 30 fast chargers that is about 1.2 million triangles for the arms, plus the shadow pass. Only parts half
  a metre or more cast shadows (a link, a casting, a column).
- **Posed by the twin.** Each robot keeps a skeleton of the CAD's joint nodes and poses it from the same session as
  before: the charge arm's IK angles (its joints are the twin's J1 to J6 in the same frames), the clean arm's joints
  through `catalog.cleanAngles`, the wash machine's pose through `catalog.washJoints`. The light rings, the mast strip,
  the beacon and the stop lamps show the robot's state per instance; the brushes turn on their shafts.
- **What the site draws itself stays with the site.** The clean arm's header beam, drop column and clamps are the
  canopy's steel (`SolarCanopy`). The charge arm's riser and supply and the wash machine's rails are the robots' own,
  so `ChargingField` and `WashBays` stop drawing their simple ones once the CAD has loaded. One kind of site works is
  the robot's in the yard, because nothing else draws it: the charge arm bed's 12 grout blocks (`glb.DEPOT_SITE_KEEP`;
  without them its plates stood 77 mm over the deck).
- **Parts set flush in the deck draw over it** (2026-11-15, finding 19). The charge arm's channel and feed covers, and
  the wash machine's trench and pit covers and rail anchor plates, have their top face at the deck's own height, and
  drawn plainly they lost the depth test to the asphalt: the channel vanished from the yard, with z-fighting speckle
  along it. Their draws now take a polygon offset (`DepotCadOptions.deckY`), as the deck paint does, and cast no
  shadow. That is 1 more draw for the charge arms and 2 for the wash machines. **Still drawn over the supply, and not
  changed here:** `ChargingField`'s concrete pad from the fixed-mount design (2026-09-30) runs from behind the cabinet
  to past the arm's J1 line, about 1 m along the car, with its top 77 mm over the deck. It hides the feed cover and
  that metre of the channel covers. The CAD's own pad stops at the bed's back edge, so the yard's pad should too; it
  is the one footprint the car solids and the 2D plan share (`depotPlacement.chargerPad`), so it is a change of its
  own.
- **The CAD carries its own cables and hoses,** so the charge arm's drawn cable catenary and the clean arm's drawn hose
  go with the procedural robots.
- **Until the CAD has loaded, or if it cannot** (it is fetched once, on first view), the yard draws the procedural
  robots as before, and says so once in the console.

**Up close: the detail model** (2026-11-15, finding 20). The build writes a third model of each robot, the **detail
model** (`public/cad/<robot>.near.glb`, `glb.py` `lod='near'`): every part of the full CAD that can be seen, as finely
as the Robotics tab draws it, fasteners, fittings and chain links included. It leaves out only the parts sealed inside
each joint actuator (its gear set, motor, brake, encoders, drive board, bearings and seals: `Item.sealed`) and the lines
under the yard's deck or in the cabinet's pad (`Item.yard_hidden`). 6.36, 3.07 and 6.61 MB; 304,631, 154,028 and
310,389 triangles in their meshes (the depot models: 35,160, 23,932 and 35,654).
- **Which robots draw it.** Each frame, the director in `robotics/cadDetail.ts` picks the robots of each kind nearest
  the camera and in its view: up to 4 charge arms and 4 clean arms within 16 m, and 2 wash machines within 22 m. It
  releases them past 19 m and 26 m, so a robot at the edge does not flicker. It fetches a kind's detail model the first
  time one of its robots comes near. A robot it picks draws in its kind's detail fleet and its depot slot stays empty.
  The two models have the same joints, so one skeleton poses both (`RobotDetail.tsx`, `detailDraw.ts`).
- **One render quality.** The choice is by distance and view only. A slow frame never lowers the picture.
- **Its lines too.** Up close, each tube has 16 sides and each chain is drawn link by link, with the lines that the
  chain carries in their lanes (`flexMesh.ts`, `NEAR_FLEX_OPTIONS`).

**Held to everything the procedural robots were held to** (`cadYard.test.ts`, on the depot model's own geometry, against
the twin's car, doors, cabin, seats, cabinet and buildings, at the twin's poses):

| robot | check | as measured |
|---|---|---|
| OTTO-CHARGE ARM | every part but the connector off the car, 135 inlets and window corners, whole cycle (≥ 0.10 m) | ≥ 0.20 m (the sweep looks no further; the full CAD: 0.37 m) |
| | the connector into the car only through the inlet the car draws | its latch hook goes 14 mm into the inlet's 35 mm recess, 60 mm from its axis (radius 68 mm) |
| | everything J1 turns off the cabinet (≥ 0.15 m), the riser and trunk (≥ 0.05 m), the fault beacon (≥ 0.20 m), duty cycle and transits | 0.182, 0.411, 0.492 m |
| OTTO-CLEAN ARM | every part but the wand off the car and the open doors, whole cycle, both columns (≥ 0.10 m) | 0.104, 0.109 m |
| | the wand only through the door (≥ 0.03 m from its edges), in the cabin's free space, off the seats (≥ 0.01 m) | 0.107, 0.031, 0.014 m |
| | the cabin vision pod outside the car, off it and the open doors (≥ 0.03 m, the wand's margin) | 0.041, 0.217 m |
| | at home and swinging, nothing under 2 m over the car | 2.12 m |
| both arms | 0.10 m apart in every pose the twin's interlock lets them share | 0.249 m (the wand in the cabin, the connector latched outside the same flank) |
| OTTO-WASH | inside every bay's walls and partitions, every pose (≥ 30 mm) | 48 mm |
| | the frame off the car (≥ 1.0 u); a brush in no deeper than its bristles give; every other moving part off the car (≥ 0.2 u) | 3.47 u; side 0.180, top 0.150 u (their limits); 0.34 u |
| | off an open door (≥ 0.25 u), the wands into the car only through it | 1.11 u; every wand point inside the car is in the door, in the cabin, off the seats |
| | a car drives under the retracted machine wherever it stands (≥ 1.0 u) | 1.40 u |

`cadDepot.test.ts` holds that the depot model is the full CAD's machine (the same joints at the same rest frames, only
its parts), that the instanced parts redraw it exactly, and that posed by the twin's joints the CAD's working points
stand where the twin's do: the clean arm's wrist pivot and nozzle within 1 mm of `cleanArmPose` all cycle, the wash
machine's gantry and knives where `washPose` puts them, and each detail arm's elbow, wrist and pad within 1 mm of
`detailArm.ts`.

## What the two cockpits show

Chase, 2026-11-09: *"Pulse should have depot/operator level info on the functionality of the machines (not
necessarily CAD-level, but functionality and facts). Orchestra needs just user/asset/vehicle owner detail from a stall
or stage perspective. ... I think just the twin needs the CAD level detail."*

So the CAD stays in this tab, and the two cockpits get the robots at their own level:

| | who reads it | what it shows |
|---|---|---|
| the twin, Robotics tab | engineering | every part, the clash check, the service lines, the cycle on the CAD |
| OTTO-PULSE, Robots tab | the depot's crew, every owner's cars | what each machine does, its steps, facts and safety lines; what each arm and each wash bay is doing now; the run's results |
| OrchestrAV, each car's card | one fleet owner, its own cars | the machines at work on the car, the visit stage by stage with the station and the machine that does each stage, and what each machine does to the car |

**What a machine IS has one home, here.** `machineFacts.ts` builds `public/cad/robot-facts.json` from what this tab
already holds: `ROBOT_INFO` and `FUNCTIONS` (the name, the summary, the functions), `cycleSteps()` (the steps and their
times, from the twin's phase tables), the parts lists' subsystem sentences and specs (the facts and the safety lines),
and the cycle times in `cleanArmSpec.ts` and `washSpec.ts`. A fact that quotes a parts-list sentence fails the build
when that sentence is gone. It adds the sentences an owner reads. `machineFacts.test.ts` holds the committed file to
the builder's output, the steps to the tab's, the charge arm's connect and release times to `ARM_TIMING_DEFAULTS`,
and every sentence to plain words (20 words at most, no semicolons, no joint names for an owner). Write the file again
with `ROBOT_FACTS_WRITE=1 npx vitest run src/lib/robotics/machineFacts.test.ts`.

Each cockpit carries a copy at `src/lib/twin/robotFacts.json`. **When `public/cad/robot-facts.json` changes, copy it
to both cockpits**, byte for byte. Their `src/lib/twin/robots.ts` reads it, and their tests read the machine names and
step words from it.

**What a machine is DOING is never in that file.** The cockpits read it from the feeds this cockpit reads:

- the charge arm: the snapshot's `stalls_status` (`tethered`, `tether_direction`, `tether_phase`), its open cycles with
  their retries (`arm.cycles`), its times and its results for the run (`arm.timings`, `arm.accuracy`);
- the cleaning arm: the car's visit atom `interior_tidy` with `performed_by: 'stall_cabin_robot'`, the stall
  (`robot_stall_id`) and its times (`started_at`, `ends_at`, `done_at`);
- the wash machine: the car's `bay_seat` (`since`, `ends_at`) while its state is `in_wash_bay` or `in_detail_bay`;
- a car's stages: `ottoq_depot_cards` 1.5, each step with its station (`to_stall_code`, `to_stall_kind`);
- the run's service counts: `ottoq_twin_kpi_board` (`service.by_service`), and `ottoq_twin_events_window.by_type`
  for the arm's events.

So `TwinVisitAtom` in `src/lib/ottoTwin.ts` carries `performed_by`, `awaiting_triage` and `triage_verdict` (the
snapshot has published them since otto-q-core 0512), and the cockpits copy that type with the rest of the wire types.

**Links both ways.** `/?tab=robotics&robot=<charge_arm|clean_arm|wash_gantry>` opens this tab on one machine
(`cockpitLinks.ts`: `tabFromSearch`, `robotFromSearch`; an unknown robot opens the charge arm). PULSE's Robots tab
links each machine to it ("Engineering model in the twin"). This tab's banner links the other way, to PULSE's Robots
tab (`pulseRobotsUrl`: `/?tab=robots`, with `source=twin&run=` while the run on screen is live), because the CAD is
design data and PULSE shows what each machine is doing now.

## Honest limits

- Bought parts (gears, motors, bearings, encoders, blowers, the connector) are drawn as accurate envelopes with their
  real interfaces, not the vendor's internal geometry. Gear teeth are drawn at 64 a gear; the real counts are in the
  part's spec.
- Fastener head sizes are the standards' nominal values (`cad/SOURCES.md` says which were cross-read). Tightening
  torques are computed by the VDI 2230 method at friction 0.12 and match the published table where checked.
- No FEA, no fatigue or bolted-joint slip check beyond the torque method, and no dynamics in the load check.
- The clash check measures the solids as drawn, at separate poses: the stowed pose, each pose the tab offers, and the
  middle and the end of each cycle step. It does not sweep the motion between two poses, so a part can pass through
  another between them unseen. A bought part is its envelope, so a clash inside a vendor's part cannot be seen, and an
  envelope can show a clash the real part would not have. Overlaps under 10 mm³ are not counted (they are the size of
  the booleans' tolerance on faces that touch). Cables and hoses are drawn in one route on one link, so they do not
  follow a joint; where a run crosses a joint the CAD draws a gap or a swivel.
- The contact test proves that each part touches another within 0.3 mm, not that it is fastened: a part that only
  rests against its neighbour passes. Screws are checked against the threads the CAD does not draw only by volume
  (the overlap must lie inside the screw's own hole cylinder, below its head).
- Far from the camera, the depot's 3D view draws the CAD's depot model, not the full CAD: fasteners and parts inside
  the actuators are left out, and curved faces are coarser (a curved face is within about 1% of its part's size). Up
  close it draws the detail model: every part that can be seen, the parts sealed inside the actuators left out. The 2D
  plan still draws each robot's outline from the twin's kinematic points (`robotPlan.ts`).
- The cable schedule's duct and arm pieces are planned routes, not lines drawn one by one: their tolerance says how
  much the dressing can change them. Its joint cables are straight between 2 points of the model, plus up to a quarter
  for their dressing in the casting, and so is the wash arms' pure-water tube through J1 to J3. Its tails are
  assumptions, each one stated.
- The charger is drawn at a bought all-in-one charger's outline, but its inside is a layout, not that charger's: the
  power modules, the main breaker and the devices are class sizes, each marked ASSUMPTION, except the cooling unit,
  which is a bought unit's size. Its panel wiring between its devices is not drawn: it is the charger maker's wiring
  diagram. Each post's feed is measured on a duct bank route the civil design has not drawn (`siteFeeders.ts`, an
  ASSUMPTION), and the office as the network switch's place is one too.
- Inside an actuator nothing is drawn but its parts: the status rings' receptacles are wired to their drive boards by
  the actuator's maker, and the wash arms' pure-water tube passes J1 to J3's glands and bores as the joint cable does,
  unseen. The copper inside the charge arm's castings is bonded and strapped as drawn; the passages the arm's terminal
  boxes seal round it are drawn as plain ports, not as glands.
- The yard's clearance tests sample the depot model's vertices, as the procedural tests sample the procedural robots'.
  The two-arm test covers the pairs the twin's interlock lets happen (the clean arm goes out over the car only while
  the charge arm is stowed or latched; the charge arm moves only while the clean arm is home), not every combination.

## The tab

After Research, with a wrench; a banner says *Engineering CAD. Design data, not live.* Opening it widens the panel to
full width on a desktop (Esc returns it). Pick a robot, or a function (charging, interior, vacuum, overhead cleaning,
wash bay); turn, frame, explode and cut the model; hide the fasteners; show the twin's car; pose it from the twin's
code; isolate a major function (what it does, how, specs, parts, screws, mass) and the parts list narrows to it; pick a
part in the list or the view and the rest x-rays while the camera zooms to it; its card gives the standard, size,
grade, material, mass, tightening torque and where it is used. The overview lists the cable schedule: each line with
its route and order lengths; open a line for each piece of its route, and pick a piece to select it in the model.
Downloads: STEP, GLB, the parts list and the cable schedule (CSV).

**Pick a step** (2026-11-11). Each step in "How it runs" is a button: the model takes the pose that step ends in (the
connector in, the wand in the cabin). A cockpit can ask for a step with `?tab=robotics&robot=<machine>&step=<id>`.
OTTO-PULSE's status feed links each step here. PULSE draws no model and has no live follow (Chase, 2026-11-11).

**Follow a robot in the depot** (2026-11-11) poses the model from a machine the yard draws now. It is offered while a
run plays in the yard, and it is the one time this tab reads the run. The pose is not a second evaluation: it is the
motion driver's own session for that stall or wash bay (`armSessionAt`, `cleanSessionAt`, `washSessionAt`) through the
pose code the yard uses (`poseFor` with the port of the car the arm serves, `cleanSessionJoints`, `washPoseAt`), in
`src/lib/robotics/liveFollow.ts` and `src/components/robotics/useLiveFollow.ts`. The machine that works is picked
first, and a list gives the others. The banner then reads *Engineering CAD. The pose follows Fast charger 02 now.*, a
line gives the step and the car, and the joint sliders become read-outs. A pose preset, the cycle or Reset ends it.
Three limits, stated on purpose. The model stands on one side of its car, so an arm on the other side shows as its
mirror image, and the tab says so. The model's car is the sample car, at the followed car's port position. The 3D yard
limits how fast a drawn joint turns, and the model shows the solved pose, so the two can differ for a moment in a fast
move. The follow reads and decides nothing.

**Run the cycle** plays the robot's whole cycle on the CAD, at 1x to 8x, with the step it is on: the charge arm through
`poseForPhase` (unstow to retract, to the same rear-quarter port), the clean arm through `cleanJointsAt` (doors to
doors), the wash machine through `washPoseAt` (settle, cabin vacuum, the 6 passes). A step the twin times by the car
(the charge, a side's clean, the vacuum) plays short and says so. `catalog.test.ts` checks the charge arm's insert ends
with the connector on the port. **Move the joints** has a slider for every axis the GLB carries, inside its limits.

`node scripts/roboticsShots.mjs --url <dev server>` shoots the tab read-only (every Supabase request aborted);
`cad-check.html` (dev only) draws one robot at a fixed camera and `scripts/cadShots.mjs` shoots it.
