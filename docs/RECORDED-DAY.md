# The recorded day: hundreds of cars in the twin's own yard

Chase, 2026-12-29:

> "could we integrate that many vehicles into the actual simulation so that we can visually see hundreds of vehicles
> theoretically integrated into OTTO-Q and able to recall and return with little to no [wait] at any given time?"

The live twin holds 116 cars. The research lab (otto-q-core, `lab/research/p4_max_throughput`) runs the twin's engine on
a private copy of the depot with several hundred. `day.html` plays one such day, recorded, in this app's own 3D yard:
the scene (`DepotScene3D`), the motion driver (`TwinMotionDriver`) and the stall map are the live twin's. Only the source
of the snapshots differs.

And on 2026-12-30:

> "I love having whole day recordings of runs to fast-forward through that demonstrates demand, etc. with the charts and data
> available live in the twin if possible. That was a great visual depiction to "show" rather than just "tell" or state something."

So charts of the day stand beside the yard and grow with its clock.

It is a recording and not live. The banner says so at every size and scroll position. The page asks the live twin for
nothing: its only request for data is the day's own file, from this site. The fonts come from Google. No control on it starts,
stops or changes a run.

## Where it lives

| | |
|---|---|
| Page | `day.html`, the third entry in `vite.config.ts`. It shares the `three` and `vendor` chunks and loads none of the cockpit. |
| Short form | `/day` redirects to `/day.html`, and keeps the query (`src/main.tsx`). |
| Links to it | `src/day/RecordedDays.tsx`: one link for each day, on the Capacity tab and at the top of the Runs tab. It opens in its own window, and says that the day is simulated and not live. |
| Code | `src/day/`: `DayPage.tsx` (the page), `useDayPlayer.ts` (its clock), `DayCharts.tsx` (the charts up to the clock), `FleetBoard.tsx` (one mark for each car), `DayStrip.tsx` (the 24 hours), `dayWords.ts` (words, colours, numbers), `days.ts` (the list of days). `src/lib/recordedDay.ts` reads a file and rebuilds any tick as a `TwinSnapshot`. |
| Days | `public/days/<name>.json`, and one line each in `src/day/days.ts`. The first one opens. With more than one, the page has a button for each; `?day=<name>` opens one directly. |
| Service worker | None, and `public/sw.js` never caches the page as the app shell. |

## A day's file

`record_day.py follow` reads `public.ottoq_twin_snapshot`, the read the cockpit itself makes, after every tick of a lab
day. `record_day.py pack` keeps what the yard draws (state, stall and battery of each car, bay seats, the arm's work, legs
on site, holds and faults on stalls), with the day's score from `score_day.py`. A field the recording does not carry is
absent from the rebuilt snapshot, and is never filled in.

One state is written more exactly than the snapshot has it. The engine parks a car that is ready in `staged_awaiting_service`
when it thinks of a top-off for idle cars, and its own step for that car still says "ready". The page would count such a car
among the cars that wait. With `--db` (the day's database) `pack` reads that step from the run's events and writes the car as
`staged_for_departure`. The days in the list are packed this way.

With `score_day.py --clock` the score also carries what the charts need, and `pack` puts it in the file:

| key | what it holds |
|---|---|
| `jobs` | Each job of the day: when it began (seconds from the start), its kind (0 a charge, 1 a wash, 2 work in a service bay), the minutes it had waited, and the car. The scorer writes the same list that it scores, and stops if the two differ. |
| `still_waiting` | The jobs that had not begun when the day ended, with their minutes so far. |
| `kw` | The power of all chargers for each minute, in kW, from the meters the engine keeps. |
| `riders` | How many cars riders would take each minute if the fleet had no end. The number that each tick carries is the engine's own target, and the lab stops that one at 90% of the fleet. |

A file without them opens as before, and the page leaves those charts out.

A day fit to show is a finished day of a run from committed files, with its score, in which no car left short or with work open
(CLAUDE.md rule 9). `DayPage.test.tsx` holds every file in `days.ts` to that. A day that was changed while it ran is for
tests only (`src/day/__fixtures__/`).

To add one, in otto-q-core, folder `lab/research/p4_max_throughput`, on the computer that has the lab's databases:

```bash
/var/tmp/ottoq_lab_venv/bin/python -I record_day.py follow <database> --out day.jsonl      # while the day runs
/var/tmp/ottoq_lab_venv/bin/python -I score_day.py <database> --clock --out clock.jsonl
/var/tmp/ottoq_lab_venv/bin/python -I record_day.py pack day.jsonl --name <name> --score clock.jsonl --db <database> --out <name>.json
```

`score_day.py` scores the last 24 hours of a run. For one day of a longer run (a weekend), give it the end of that day, and give
`pack` its 6 AM and its length:

```bash
/var/tmp/ottoq_lab_venv/bin/python -I score_day.py <database> --clock --until 2026-09-20T11:00:00+00:00 --out clock.jsonl
/var/tmp/ottoq_lab_venv/bin/python -I record_day.py pack day.jsonl --name <name> --score clock.jsonl --from 2026-09-19T11:00:00+00:00 --hours 24 --db <database> --out <name>.json
```

`pack` takes the score of the same run whose day starts then.

The days in the list are of the final rules of the lab. Chase settled four of these rules (otto-q-core `CLAUDE.md`, rule 9). On 2026-12-30:
no car works with an open fault, a scheduled wash waits for the next visit, and a car that is known to be dirty comes home. On 2026-12-31: a car that only
needs a charge comes home between 15 and 20% battery.

| name | the day | what it shows |
|---|---|---|
| `saturday-400` | a mild Saturday with 400 cars, run d5c75533 | the busiest day of the week: no charge waits over 22 minutes |
| `friday-400` | the Friday before it, the same run | the standard holds: no charge waits over 23 minutes |

## What it shows

- **The yard.** Every car at the depot, in the stall the engine gave it. If the yard cannot draw a car, the page says how
  many it draws of how many are there.
- **The day so far.** Five charts on one clock: the cars riders ask for (all of them, also above the fleet) against the cars out, the wait of each job against the
  30 minutes, the fast chargers in use and the cars that wait, the power of all chargers, and the average battery of the
  fleet. They hold nothing that the clock has not reached. The four numbers above them count the same way as the results of
  the whole day, so at the end of the day they are equal (`DayPage.test.tsx`). Point at a chart to read an earlier time in all
  of them, or at a dot to read its job.
- **The board.** Every car of the fleet, one mark each, in the group of what it does now, emptiest battery first. A car
  away from the depot is on the board only: the recording holds no place for it, so the page draws none.
- **The strip.** Cars out on the road against the cars riders ask for, and what the cars at the depot do. Drag it, or use
  the arrow keys (5 minutes), Page Up and Page Down (1 hour), Home and End.
- **The results**, as the lab scored them, and **why the cars came home**: visits for a charge apart from visits for other
  work, as Chase asked on 2026-12-28.

## Each car in its own stall

The twin moves a chain of cars in one tick: car A leaves stall X, and car B takes X. When the driver reads B first, A still
stands in X. The driver then gives B the first free stall of the lane, and keeps it there, because a car must not change its
stall on every read. With 116 cars that is rare. With 600 it is not: each car in a wrong stall keeps the next car out of its
own. Share of the parked cars that stood in a stall the twin had not given them, in 45 sim-minutes played at 8x:

| recorded hours | the live twin's rule | this page's rule |
|---|---|---|
| 600 cars, evening (lab run 3f91740a) | 597 of 5,404 (11.0%) | 1 of 5,405 |
| 650 cars, night (lab run e7c980c3) | not measured | 2 of 5,169 |

So the page turns a rule on in the driver (`twinMotionDriver.waitForOwnStall`), and off again when it closes. With it, a car
waits where it is until its stall is free, for two ticks at most. Then the old rule takes over. A car also leaves a parking
stall that the driver chose, as soon as its own is free. `TwinMotionDriver.ownstall.test.ts` holds both.

**The live twin does not use the rule.** Its motion limits (`motionAudit.replay.test.ts`) were measured without it, and the rule
breaks two of them on one recorded run (`fresh0922` at 8x): 86 sharp turns against a limit of 68, and 11 overlaps against 10. A
live run with several hundred cars needs that solved first, or it will show about one parked car in ten in the wrong stall.

## Speeds

1x, 3x and 8x play the recorded clock, and the motion driver drives the cars between ticks. 8x is the twin's own ceiling
(`MAX_VIEW_MULT`). The time lapse steps 5 sim-minutes each half second. No car can be drawn on its way at that speed, so
each step is a new showing: the yard places every car where the recording has it. A jump in time does the same.
