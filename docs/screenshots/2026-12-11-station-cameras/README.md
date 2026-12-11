# 2026-12-11: station cameras and the Tour

The 3D cockpit's camera presets after the change: 3 overviews, 11 station shots, and **Tour**, which cuts between the
stations at work every 1.5-2 s. Taken through the real cockpit on the dev server, playing the recorded run
`chase1006` at about 200-300 s (read-only fixture playback, `scripts/lib/fixturePlayback.mjs`). The 3D was drawn in
software (SwiftShader) at about 1 fps, so these are still frames: they show framing and what the tour picks, not
how the motion looks.

| File | What it shows |
|---|---|
| `01-preset-row-overview-stations-tour.jpg` | The desktop preset row: Bird Eye, Aerial, Hero, then the stations (the 30-DCFC build has no L2 stalls, so L2 Charger is not offered), then the red Tour button. The Wash preset is on: its station shot frames a wash bay with a car in it. |
| `02-tour-wash-bay-caption-stop-tour.jpg` | Tour on: the lower-third caption ("OTTO-WASH · Wash bay 1") and the row folded to one Stop Tour button. |
| `04-tour-ride-a-car.jpg` | Tour: a ride shot behind a car on the road (the camera reads the car's pose every frame). |
| `05-tour-exit-arch.jpg` | Tour: a car leaving under the exit arch. |
| `06-tour-service-bay.jpg` | Tour: a car between the tire racks in service bay 2. |
| `07-tour-clean-arm.jpg` | Tour: the clean arm over a car at DCFC-04. |
| `08-tour-overview-hero.jpg` | Tour: the Hero overview, which opens each round. |
| `10-shot-arrival.jpg` | Arrival: a car under the arrival arch. |
| `11-shot-charge-arm-1.jpg`, `12-shot-charge-arm-2-top-down.jpg` | Charge Arm, both angles, at DCFC-01 (a west-column stall): close on the arm at the car's port, then down onto it. |
| `13-shot-clean-arm-1-top-down.jpg`, `14-shot-clean-arm-2.jpg` | Clean Arm, both angles. |
| `15-shot-wash-through-door.jpg` | Wash: through the bay's north door, the car in the machine's portal. |
| `16-shot-service-bay.jpg` | Service: from inside the bay's north end. |
| `17-shot-dcfc-hall.jpg` | DCFC Hall, at the end of its push-in: from inside canopy A's hall at its south end, looking north. |

The tour frames (02-08) were taken before the last framing fixes (see the PR): the Charge Arm and DCFC Hall shots
changed after them, so no tour frame of those two is kept here; 11, 12 and 17 show them as they are now.
