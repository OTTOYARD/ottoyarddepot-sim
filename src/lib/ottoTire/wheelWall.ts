/**
 * WHAT A SERVICE BAY'S WHEEL WALLS HOLD, as OTTO-Q says it, and where the yard draws it.
 *
 * OTTO-Q keeps the walls' stock (otto-q-core 0862): a set of 4 wheels for a named car, in the walls of one service bay.
 * Each set in a wall has a numbered SET CELL (0864), counted apart for new sets (the upper tier) and worn sets (the
 * floor tier), and the twin's snapshot carries each wall's sets as `wheel_walls`. This file reads that and gives the
 * yard 3 answers, all pure:
 *   · which wheel cells a set cell is (SET_COLS): 2 columns in each side wall, the front wheel's and the rear wheel's;
 *   · which cells a car's replacement uses (planFor): the new wheels come from the car's own set's cell, and the wheels
 *     that come off go to the floor tier's lowest free set cell, which is the cell OTTO-Q gives the worn set when the
 *     job is done (0864's trigger: the lowest cell no other set of its kind holds);
 *   · every stock wheel to draw (stockWheels), less the wheels the job running in the bay draws as its own.
 * A set stands in the same place from the snapshot that first names it to the one that last does: nothing here depends
 * on the order of the sets.
 *
 * NOT SAID IS NOT EMPTY. With no `wheel_walls` in the snapshot (an older engine, or no run) the yard draws the stand-in
 * stock (standInWheels): the upper tier full of one model's wheels. A wall the engine names with no set is drawn empty.
 */
import { DEFAULT_PLAN, type CellPlan } from './tireCellProgram';
import type { TireJob } from './tireProgram';
import { tireSecuring, type TireSession } from './tireSession';
import { STOCK_COLS } from './tireWheels';

/** The wheel columns of each set cell, each side: [the front wheel's, the rear wheel's]. Cell 0 is the default plan's. */
export const SET_COLS: readonly (readonly [number, number])[] = [[4, 2], [5, 3], [1, 0]];

export interface WallSet { vehicleId: string; cell: number }
/** One service bay's walls: how many set cells each tier has, and the sets in them. */
export interface WheelWallStock {
  newCells: number;
  wornCells: number;
  newSets: WallSet[];
  wornSets: WallSet[];
}
/** One stock wheel to draw in each side wall: its tier and column, and the car its set is for (null: the stand-in). */
export interface StockWheel { tier: 0 | 1; col: number; vehicleId: string | null }
/** The tire job the bay's machine is on, as the stock sees it: playing, or done with the car still in the bay. */
export interface WallJob { vehicleId: string; job: TireJob; state: 'working' | 'done' }

/** The job a session is on, as the stock sees it: playing, or run to its end with the car still in the bay. */
export function wallJobOf(s: TireSession): WallJob | null {
  // at work, or securing the car after a seat that ended early: the job's wheels are the job's to draw
  if ((s.phase === 'working' || tireSecuring(s)) && s.job && s.vehicleId) return { vehicleId: s.vehicleId, job: s.job, state: 'working' };
  if (s.phase === 'home' && s.completedFor && s.completedJob) return { vehicleId: s.completedFor, job: s.completedJob, state: 'done' };
  return null;
}

/**
 * The job the stock is drawn for. The yard draws a job's loose wheels only for a car it has a model for (a car drawn as
 * the one generic car keeps its wheels), so the stock leaves that car's sets as OTTO-Q says them. A session that ran to
 * its end names no model (it is at home): the car's own model answers, so the worn set stands in the floor tier and the
 * new set is not drawn back in the wall in the ticks before the snapshot says the car was fitted.
 */
export function wallJobFor(s: TireSession, modelOf: (vehicleId: string) => string | null): WallJob | null {
  const job = wallJobOf(s);
  if (!job) return null;
  return (job.state === 'working' ? s.model : modelOf(job.vehicleId)) ? job : null;
}

const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);

function readSets(raw: unknown): WallSet[] {
  if (!Array.isArray(raw)) return [];
  const out: WallSet[] = [];
  const taken = new Set<number>();
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const { vehicle_id, cell } = r as { vehicle_id?: unknown; cell?: unknown };
    const c = int(cell);
    // a set with no cell, or a second set in one cell, cannot be drawn in a place of its own: it is left out
    if (typeof vehicle_id !== 'string' || c === null || taken.has(c)) continue;
    taken.add(c);
    out.push({ vehicleId: vehicle_id, cell: c });
  }
  return out.sort((a, b) => a.cell - b.cell);
}

/**
 * The snapshot's `wheel_walls`, by the twin's stall id of each bay. Null when the snapshot does not carry the key.
 */
export function readWheelWalls(raw: unknown): Map<string, WheelWallStock> | null {
  if (!Array.isArray(raw)) return null;
  const out = new Map<string, WheelWallStock>();
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const w = r as { stall_id?: unknown; new_set_cells?: unknown; worn_set_cells?: unknown; new_sets?: unknown; worn_sets?: unknown };
    if (typeof w.stall_id !== 'string') continue;
    out.set(w.stall_id, {
      newCells: int(w.new_set_cells) ?? SET_COLS.length,
      wornCells: int(w.worn_set_cells) ?? SET_COLS.length,
      newSets: readSets(w.new_sets),
      wornSets: readSets(w.worn_sets),
    });
  }
  return out;
}

/** The lowest set cell no set in `sets` holds, of the cells the yard can draw; 0 when every one is taken. */
function lowestFree(sets: readonly WallSet[], cells: number): number {
  const n = Math.min(cells, SET_COLS.length);
  for (let c = 0; c < n; c++) if (!sets.some((s) => s.cell === c)) return c;
  return 0;
}

/** The floor tier's set cell the next worn set takes. With the tier full OTTO-Q records the oldest set as collected and
 *  the yard does not know which that is: it answers cell 0. */
export const nextWornCell = (w: WheelWallStock): number => lowestFree(w.wornSets, w.wornCells);

/**
 * The cells a car's replacement uses in this bay. The new wheels come from the car's own set's cell; when the wall does
 * not hold its set (OTTO-Q does not send such a car here: 0862), from the lowest free cell, so the job's wheels are
 * drawn in no other set's place. With no wall said, the default plan.
 */
export function planFor(wall: WheelWallStock | null, vehicleId: string): CellPlan {
  if (!wall) return DEFAULT_PLAN;
  const own = wall.newSets.find((s) => s.vehicleId === vehicleId);
  const worn = wall.wornSets.find((s) => s.vehicleId === vehicleId);
  const newCol = SET_COLS[own ? own.cell : lowestFree(wall.newSets, wall.newCells)] ?? DEFAULT_PLAN.newCol;
  // a page that opens after the fitting reads the worn set already in its cell: the job's old wheels go there
  const oldCol = SET_COLS[worn ? worn.cell : nextWornCell(wall)] ?? DEFAULT_PLAN.oldCol;
  return { newCol: [newCol[0], newCol[1]], oldCol: [oldCol[0], oldCol[1]] };
}

/**
 * Every stock wheel in one side wall (both sides hold the same), for what OTTO-Q says the walls hold and the job the
 * bay's machine is on. The job's own car's wheels are the job's to draw while it plays (tireWheels.wheelPlaces). When
 * it is done the new wheels are on the car, and the worn set stands where the job left it (`plan.oldCol`) until the
 * snapshot names it there.
 */
export function stockWheels(wall: WheelWallStock, job: WallJob | null, plan: CellPlan | null): StockWheel[] {
  const out: StockWheel[] = [];
  const replacing = job && job.job === 'replacement' ? job : null;
  const put = (tier: 0 | 1, cols: readonly [number, number], vehicleId: string) => {
    for (const col of cols) if (!out.some((o) => o.tier === tier && o.col === col)) out.push({ tier, col, vehicleId });
  };
  // the cells the playing job's own wheels use: no other set is drawn in them, whatever the snapshot says
  const jobCols = replacing?.state === 'working' && plan ? plan : null;
  for (const s of wall.newSets) {
    const cols = SET_COLS[s.cell];
    if (!cols || s.cell >= wall.newCells) continue;
    if (replacing && s.vehicleId === replacing.vehicleId) continue;
    if (jobCols && cols.some((c) => jobCols.newCol.includes(c))) continue;
    put(1, cols, s.vehicleId);
  }
  for (const s of wall.wornSets) {
    const cols = SET_COLS[s.cell];
    if (!cols || s.cell >= wall.wornCells) continue;
    if (replacing?.state === 'working' && s.vehicleId === replacing.vehicleId) continue;
    if (jobCols && cols.some((c) => jobCols.oldCol.includes(c))) continue;
    put(0, cols, s.vehicleId);
  }
  if (replacing?.state === 'done' && plan && !wall.wornSets.some((s) => s.vehicleId === replacing.vehicleId)) {
    put(0, plan.oldCol, replacing.vehicleId);
  }
  return out;
}

/** The stand-in stock, for a bay OTTO-Q says nothing of: the upper tier's stock columns full, less the 2 a replacement
 *  that is playing takes from. */
export function standInWheels(job: WallJob | null): StockWheel[] {
  const taken = job && job.job === 'replacement' && job.state === 'working' ? DEFAULT_PLAN.newCol : [];
  return STOCK_COLS.filter((c) => !taken.includes(c)).map((col) => ({ tier: 1 as const, col, vehicleId: null }));
}
