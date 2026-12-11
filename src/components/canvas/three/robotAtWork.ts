import { isArmHome, type ArmSession } from '@/lib/ottoChargeArm/roboticService';
import type { CleanSession } from '@/lib/ottoCleanArm/cleanSession';
import type { WashSession } from '@/lib/ottoWash/washSession';
import { tireStepOf, type TireSession } from '@/lib/ottoTire/tireSession';
import type { RobotState } from './stationShots';

/**
 * WHAT A STATION'S MACHINE IS DOING, AS A CAMERA CARES: moving (a shot of it shows it at work), holding (on its car but
 * still), or idle (at home, or stopped by a fault). Chase, 2026-12-11: "Bonus points for capturing each robotic station
 * clearly/squarely in action as it is working/moving." The tour shows a machine only while it works, and a moving one
 * first; the station presets frame a moving one first.
 *
 * Read from the motion driver's own sessions, the ones the yard draws (TwinMotionDriver armSessionAt, cleanSessionAt,
 * washSessionAt, tireSessionAt), so the camera picks what is on screen. A VIEW choice only: it writes nothing.
 */

/** The charge arm: on its way to the port or back (moving), plugged in and charging (holding), stowed or faulted. */
export function armAtWork(s: Pick<ArmSession, 'phase'>): RobotState {
  if (isArmHome(s.phase) || s.phase === 'fault') return 'idle';
  return s.phase === 'charging' ? 'holding' : 'moving';
}

/** The clean arm: every phase off home is a move (doors, wand, mast, reach, return). */
export function cleanAtWork(s: Pick<CleanSession, 'phase'>): RobotState {
  return s.phase === 'home' ? 'idle' : 'moving';
}

/** The wash machine: it stands still while the car settles, while the cabin is cleaned, and when it is done. */
const WASH_STILL = new Set<string>(['settle', 'cabin_hold', 'done']);
export function washAtWork(s: Pick<WashSession, 'phase'>): RobotState {
  if (s.phase === 'home') return 'idle';
  return WASH_STILL.has(s.phase) ? 'holding' : 'moving';
}

/**
 * The tire machine: home is idle (it plays only for a tire job, then waits at home while the car's seat lasts). Its
 * program holds every axis still while the nut runners loosen, seat and torque the nuts (tireCellProgram: the
 * `_unbolt`, `_seat` and `_torque` steps, and the first `home` step): holding.
 */
const TIRE_STILL = /(^home$|_unbolt$|_seat$|_torque$)/;
export function tireAtWork(s: TireSession): RobotState {
  if (s.phase === 'home') return 'idle';
  if (s.phase === 'finishing') return 'moving';
  const step = tireStepOf(s);
  return step && TIRE_STILL.test(step.id) ? 'holding' : 'moving';
}

/** The order a camera takes a station's subjects in: moving, then holding (or not known), never idle. */
export function atWorkRank(r: RobotState | undefined): number {
  return r === 'moving' ? 0 : r === 'idle' ? 2 : 1;
}
