import { activeSubjects, type ActivityInput } from './stationActivity';
import { ANGLES, OVERVIEW_NAMES, STATION_KINDS, overviewShot, stationShot, type Shot, type StationKind, type Subject } from './stationShots';

/**
 * THE TOUR'S EDIT: which shot comes next. Chase, 2026-12-10: one camera that "pans between all camera stations with
 * activities and services mid-operation, and toggles every 1.5-2 seconds ... I can screen record while that camera is
 * recording and it will pan through all major stations rapidly."
 *
 * It plays the stations in the order of a car's visit (STATION_KINDS: the arrival arch, the charge arm, the hall, the
 * clean arm, a standard charger, the wash, the service bay, the bay exit, staging, a car on the road, the exit arch),
 * takes only the stations working right now, and opens each round with one shot of the whole depot. Each visit to a
 * station takes its next working subject and its next angle, so a busy station is never shot the same way twice
 * running; at a robot station, a machine that is moving now before one that only holds its car. With nothing working
 * anywhere (no run, or an empty depot), it tours every station as it stands.
 *
 * The planner is plain logic over activeSubjects; CameraTour.tsx plays the shots. A VIEW choice only.
 */

/** Each shot lasts 1.9 to 2.4 s of wall clock, varied so the cuts do not tick. Chase asked for "every 1.5-2 seconds"
 *  (2026-12-10), then, having watched it, "make each clip very slightly longer in time" (2026-12-11): 0.4 s more. */
export const SHOT_MIN_MS = 1900;
export const SHOT_MAX_MS = 2400;
/** At least this many station shots between two shots of the whole depot. */
export const STATION_SHOTS_PER_OVERVIEW = 6;

type Step = StationKind | 'overview';
const NONE: ReadonlySet<StationKind> = new Set();
const ORDER: readonly Step[] = ['overview', ...STATION_KINDS];

export class TourPlanner {
  private at = 0;
  private visits = new Map<Step, number>();
  private sinceOverview = Infinity;
  private lastKey = '';
  /** the subject each station was last shown with (its stall, or the car) */
  private lastSubject = new Map<Step, string>();

  /**
   * The next shot, given what is working now. `absent`: stations this depot does not have (no standard charger in the
   * 30-post build), which an idle tour skips too.
   */
  next(active: Record<StationKind, Subject[]>, absent: ReadonlySet<StationKind> = NONE): Shot {
    const idle = STATION_KINDS.every((k) => active[k].length === 0);
    for (let tries = 0; tries < ORDER.length * 2; tries++) {
      const step = ORDER[this.at];
      this.at = (this.at + 1) % ORDER.length;
      if (step !== 'overview' && absent.has(step)) continue;
      const shot = this.shotFor(step, active, idle);
      if (!shot) continue;
      const key = `${shot.kind}|${shot.label}|${shot.from.yaw.toFixed(0)}`;
      // never the same shot twice running (one station busy, one angle): take the next step instead
      if (key === this.lastKey && tries < ORDER.length) continue;
      this.lastKey = key;
      return shot;
    }
    // unreachable: the overview always answers once enough station shots have played, and idle tours every station
    return overviewShot('Hero');
  }

  private shotFor(step: Step, active: Record<StationKind, Subject[]>, idle: boolean): Shot | null {
    const n = this.visits.get(step) ?? 0;
    if (step === 'overview') {
      if (this.sinceOverview < STATION_SHOTS_PER_OVERVIEW) return null;
      this.visits.set(step, n + 1);
      this.sinceOverview = 0;
      return overviewShot(OVERVIEW_NAMES[[2, 1, 0][n % 3]]); // Hero, Aerial, Bird Eye
    }
    // A machine that moves now, when one does (Chase, 2026-12-11: "capturing each robotic station clearly/squarely in
    // action as it is working/moving"); else every subject working there (an arm holding its plug, a car at an arch).
    const moving = active[step].filter((s) => s.robot === 'moving');
    const subjects = moving.length ? moving : active[step];
    if (!subjects.length && !idle) return null;
    this.visits.set(step, n + 1);
    this.sinceOverview++;
    // A new subject on each visit, and each subject a new angle on each of its own visits: subject n % m, angle
    // floor(n / m) + n % m (one subject: the angle turns every visit; m subjects: each one's angles still alternate).
    const m = subjects.length;
    let i = n % m;
    // The working set changes between visits (cars arrive and leave), so n % m can land on the stall shown last time:
    // take the next one instead, when there is another.
    if (m > 1 && subjectKey(subjects[i]) === this.lastSubject.get(step)) i = (i + 1) % m;
    const sub = m ? subjects[i] : undefined;
    if (sub) this.lastSubject.set(step, subjectKey(sub));
    const angle = m ? Math.floor(n / m) + (n % m) : n;
    return stationShot(step, angle % ANGLES[step], sub);
  }
}

const subjectKey = (s: Subject) => s.stallId ?? s.carId ?? `${s.x},${s.y}`;

/** The next shot from the live depot (a convenience over activeSubjects for the tour and its tests). */
export function nextShot(planner: TourPlanner, input: ActivityInput): Shot {
  return planner.next(activeSubjects(input));
}

/** A shot's length: 1.9 to 2.4 s. `rand` is 0..1. */
export function shotLengthMs(rand: number): number {
  return SHOT_MIN_MS + Math.min(Math.max(rand, 0), 1) * (SHOT_MAX_MS - SHOT_MIN_MS);
}
