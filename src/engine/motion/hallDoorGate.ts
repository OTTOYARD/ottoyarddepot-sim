// ============================================================================
// hallDoorGate.ts: WHICH CHARGING-HALL DOORS STAND OPEN.
//
// The twin says whether the halls' stall doors work or stand open (otto-q-core 0850,
// the snapshot's `hall_doors`, from its own weather). When they work, a door is open for
// a car that drives in or out through it, and down otherwise. This file reads the twin's
// answer and, for one door, says whether a car needs it open. It decides nothing about a
// car: no door holds, slows or turns a car (otto-q-core rules 9 and 13).
//
// FAIL-SAFE DIRECTION: open. A snapshot with no `hall_doors` (an older engine, no run)
// reads as held open, and a door with any car's body across its line is open.
//
// A STUCK DOOR (otto-q-core 0859). The twin can say a stall's door is stuck shut
// (`hall_doors.stuck`). That door is down whatever the weather and whichever car is near,
// because the engine seats no car there and holds the car inside until the repair. The one
// exception is a body across the line: a curtain is never drawn through a car.
// ============================================================================
import { CAR_LENGTH, CAR_WIDTH } from "./traffic";

export type HallDoorMode = "none" | "working" | "held_open";

/** The twin's answer, from a snapshot. Absent or unknown reads as held open. */
export function readHallDoorMode(snap: { hall_doors?: { mode?: string | null } | null } | null | undefined): HallDoorMode {
  const m = snap?.hall_doors?.mode;
  return m === "working" || m === "none" ? m : "held_open";
}

/** The twin's stall ids whose door is stuck shut now. Absent or malformed reads as none stuck. */
export function readStuckDoorStalls(snap: { hall_doors?: { stuck?: readonly { stall_id?: unknown }[] | null } | null } | null | undefined): string[] {
  const list = snap?.hall_doors?.stuck;
  if (!Array.isArray(list)) return [];
  return list.map((d) => d?.stall_id).filter((id): id is string => typeof id === "string" && id !== "");
}

export interface DoorCar {
  x: number; y: number; moving: boolean; stallId: string | null;
  /** the drawn body's heading (radians, plan frame, 0 = east), when known: how far the body reaches across a wall line */
  heading?: number;
}
export interface DoorLine {
  stallId: string;
  /** the wall's outer face (plan x), the opening's span along it (plan y) */
  x: number; y0: number; y1: number;
  /** plan x direction from the wall into the hall: +1 for a west wall, -1 for an east wall */
  inward: 1 | -1;
}

/** A car bound for this door's stall opens the door from this far off (plan units, 21.5 m): the door needs about 4 s. */
export const DOOR_APPROACH_U = 45;
/** A car's centre this near the wall line has its body across it (half a car's length, 5.1u, less the angle). */
export const DOOR_STRADDLE_U = 5;
/**
 * THE BODY'S OWN REACH, WHEN ITS HEADING IS KNOWN (2026-12-03). DOOR_STRADDLE_U is a car crossing the line square on or
 * turning as it goes. A car backing straight out at the stall angle (60° to the wall) reaches 4.9 cos 30° + 2.0 sin 30° =
 * 5.24u across it, past 5: measured on the 30-post back-out once the canopies were spread west and the lanes between them
 * moved 15u off the walls, a door came down on a body's corner at 8 samples, because those cars now reverse in a straight
 * line well past the wall before they swing. So a door stays open while the body reaches across its line, plus this much.
 */
export const DOOR_BODY_MARGIN = 0.3;

/** How far the drawn body reaches from its centre along plan x (a side wall's normal) at a heading. */
export function bodyReachX(heading: number): number {
  return (CAR_LENGTH / 2) * Math.abs(Math.cos(heading)) + (CAR_WIDTH / 2) * Math.abs(Math.sin(heading));
}
/** How far inside the wall a moving car still holds its door open (to its stall, 5.7 m). */
export const DOOR_INSIDE_U = 12;

/** How far from the wall line this car's centre can be with its body still across it: DOOR_STRADDLE_U, or the body's
 *  own reach plus DOOR_BODY_MARGIN when its heading is known. */
export function straddleOf(c: DoorCar): number {
  return c.heading === undefined ? DOOR_STRADDLE_U : Math.max(DOOR_STRADDLE_U, bodyReachX(c.heading) + DOOR_BODY_MARGIN);
}

/** Is any car's body across this door's line, moving or not? */
export function bodyAcross(d: DoorLine, cars: readonly DoorCar[]): boolean {
  const cy = (d.y0 + d.y1) / 2;
  const half = (d.y1 - d.y0) / 2 + 2;
  return cars.some((c) => Math.abs(c.y - cy) <= half && Math.abs((c.x - d.x) * d.inward) < straddleOf(c));
}

/** Does any car need this door open? */
export function doorOpenFor(d: DoorLine, cars: readonly DoorCar[]): boolean {
  if (bodyAcross(d, cars)) return true;
  const cy = (d.y0 + d.y1) / 2;
  const half = (d.y1 - d.y0) / 2 + 2;
  for (const c of cars) {
    const depth = (c.x - d.x) * d.inward;                // > 0 inside the hall
    const inBand = Math.abs(c.y - cy) <= half;
    if (!c.moving) continue;
    if (c.stallId === d.stallId && Math.hypot(c.x - d.x, c.y - cy) <= DOOR_APPROACH_U) return true;
    if (inBand && depth > 0 && depth < DOOR_INSIDE_U) return true;
  }
  return false;
}

/** Is this door drawn down? When it is stuck (unless a body is across its line), or when the doors work and no car
 *  needs it. */
export function doorShut(mode: HallDoorMode, d: DoorLine, cars: readonly DoorCar[], stuck = false): boolean {
  if (stuck) return !bodyAcross(d, cars);
  return mode === "working" && !doorOpenFor(d, cars);
}
