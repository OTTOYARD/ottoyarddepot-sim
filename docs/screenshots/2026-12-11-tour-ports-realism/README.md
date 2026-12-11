# 2026-12-11: longer Tour clips, ports on the car body, realism pass

The 3D cockpit after the second round of camera notes and the first realism pass. Taken through the real cockpit on
the dev server, playing recorded runs (read-only fixture playback, `scripts/lib/fixturePlayback.mjs`): `chase1006` at
about 280 s for day, `live0922` at about 25 s for night (04:37 local). The 3D was drawn in software (SwiftShader) at
about 1 fps, so these are still frames. They show framing, light and tone. They do not show how the motion looks, or
how a real GPU draws the scene.

**Before and after** (same camera; "before" is the branch before the realism pass, so the framing is already the new
one and only the light and tone change; the simulation can be at a slightly different moment):

| Files | What changes |
|---|---|
| `01-before-charge-arm.jpg`, `02-after-charge-arm.jpg` | The white arm: before, flat white in the sun with no shading. After, its curved links show light and shadow, and the cabinet face is not a flat white plane. |
| `03-before-clean-arm.jpg`, `04-after-clean-arm.jpg` | The clean arm: its white links and column show shading. The shaded asphalt is darker than before. |
| `05-before-hero-day.jpg`, `06-after-hero-day.jpg` | Hero overview by day. Cars have shape and a contact shadow, and the canopy glass does not glow. The sky is a little less blue (the tone curve). The "before" frame was taken in a smaller window, so it is cropped tighter. |
| `07-before-hero-night.jpg`, `08-after-hero-night.jpg` | Hero overview at night: almost the same (night light is unchanged; the tone curve makes it slightly darker). The "before" frame is from a smaller window. |

**After only:**

| File | What it shows |
|---|---|
| `10-charge-arm-2.jpg` | Charge Arm, second angle (down onto the arm), with the arm in the middle of the frame. |
| `11-clean-arm-2.jpg` | Clean Arm, second angle, with the joint and wands in the middle of the frame. |
| `12-follow-car-zoomed-out.jpg` | Follow Car, zoomed out: the car and the road ahead, not the rear bumper. |
| `13-service-bay.jpg` | Service: aimed at the tire machine's work along the car. |
| `14-aerial.jpg` | Aerial overview by day. |
| `15-tour-wash-bay.jpg` | Tour: a wash bay, with the lower-third caption. |
| `16-tour-follow-car.jpg` | Tour: the zoomed-out car clip. |

The recorded runs carry no tire jobs, so no frame here shows the tire machine at work.
