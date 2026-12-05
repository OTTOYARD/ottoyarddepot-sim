/**
 * WHERE EVERY WHEEL IS, for a state of OTTO-TIRE v2's program: on a hub, on a head, or in a cell of the wheel wall.
 *
 * The program (tireCellProgram.ts) says which wheel each side's head holds during each step, which stands on each hub
 * and which in each cell (`CellStep.wheels`). This file turns that and the machine's state into places in the bay, so
 * the yard draws a wheel in ONE place at every moment: a wheel leaves the car as the head pulls it, and stands in its
 * cell as the head lets go. tireWheels.test.ts holds that no wheel jumps at any change, for every model and both jobs.
 *
 * Frame: the bay's (tireCellSpec.ts): metres, +X west, +Y up, +Z north, origin on the lift mark at the floor. The west
 * side is +X. A wheel's `nx, nz` is the way its OUTER face looks.
 *
 * THE WALL'S STOCK is what OTTO-Q says each bay's walls hold (otto-q-core 0864): wheelWall.ts reads it and gives the
 * cells a car's replacement uses (its own set's) and every stock wheel to draw. While the twin says nothing of the walls
 * the yard draws a stand-in: the upper tier's 6 stock columns full and the floor tier empty (`stockCols`). During a
 * replacement the 2 cells the job takes from hold the car's own model's wheels, and the floor tier shows what came off.
 */
import { FACE_AHEAD_OF_MAST } from './tireSpec';
import { WHEEL_DROOP, type TireJob, type TireVehicle } from './tireProgram';
import { DEFAULT_PLAN, SIDES, type CellSide, type CellState, type Side, type WheelBook, type WheelId } from './tireCellProgram';
import { WALL, cellCentreY, cellZ } from './tireCellSpec';

/** The grip takes a tyre this far inside its own face (tireCellProgram: `faceGrip`). */
export const GRIP_INSIDE = 0.01;
/** The upper tier's stock columns: every column but the waiting cell. */
export const STOCK_COLS: readonly number[] = Array.from({ length: WALL.cols }, (_, c) => c).filter((c) => c !== WALL.parkCol);

export interface WheelPlace {
  id: WheelId | 'stock';
  side: Side;
  on: 'hub' | 'head' | 'cell';
  /** the wheel's centre */
  x: number; y: number; z: number;
  /** the way its outer face looks, a unit vector in the floor's plane */
  nx: number; nz: number;
}

const sign = (side: Side): number => (side === 'W' ? 1 : -1);

/** A wheel on a hub of the lifted car (front 0, rear 1), `drop` below the body's own wheel height. */
export function hubPlace(v: TireVehicle, side: Side, axle: 0 | 1, id: WheelId, y: number): WheelPlace {
  const sg = sign(side);
  return { id, side, on: 'hub', x: sg * (v.faceX - v.tyreW / 2), y, z: axle === 0 ? v.frontZ : v.rearZ, nx: sg, nz: 0 };
}

/** A wheel of radius R and width W standing in a cell: its outer face to the bay. */
export function cellPlace(side: Side, tier: 0 | 1, col: number, R: number, W: number, id: WheelId | 'stock'): WheelPlace {
  const sg = sign(side);
  return { id, side, on: 'cell', x: sg * (WALL.faceX + GRIP_INSIDE + W / 2), y: cellCentreY(tier, R), z: cellZ(col), nx: -sg, nz: 0 };
}

/** The wheel a head holds: its outer face against the grip, on the head's axis, turned with the head. */
export function headPlace(v: TireVehicle, side: Side, q: CellSide, id: WheelId): WheelPlace {
  const sg = sign(side);
  // the head looks at the car at slew 0 and at the wall at pi, and turns between them through the north
  const fx = -sg * Math.cos(q.slew), fz = Math.sin(q.slew);
  const reach = FACE_AHEAD_OF_MAST + GRIP_INSIDE + v.tyreW / 2;
  return { id, side, on: 'head', x: sg * q.x + fx * reach, y: q.headY, z: q.z + fz * reach, nx: -fx, nz: -fz };
}

/** How far a hub's wheel hangs below the body's own wheel height, for a body lifted `rise`: its suspension's droop. */
export const wheelDrop = (rise: number): number => Math.min(WHEEL_DROOP, Math.max(0, rise));

/** Every wheel of a job at one state: both sides, hubs, heads and cells. `rise` is the body's lift (tireSession.carRise). */
export function wheelPlaces(v: TireVehicle, book: WheelBook, state: CellState, rise: number): WheelPlace[] {
  const out: WheelPlace[] = [];
  const hubY = v.tyreR + rise - wheelDrop(rise);
  for (const side of SIDES) {
    ([0, 1] as const).forEach((axle) => { const id = book.hub[axle]; if (id) out.push(hubPlace(v, side, axle, id, hubY)); });
    if (book.head) out.push(headPlace(v, side, state[side], book.head));
    for (const c of book.cells) out.push(cellPlace(side, c.tier, c.col, v.tyreR, v.tyreW, c.id));
  }
  return out;
}

/** The stand-in stock's cells (upper tier, each side) while a job runs, or with none: the stock columns less the 2 the
 *  replacement takes from. */
export function stockCols(job: TireJob | null): number[] {
  return job === 'replacement' ? STOCK_COLS.filter((c) => !DEFAULT_PLAN.newCol.includes(c)) : [...STOCK_COLS];
}
