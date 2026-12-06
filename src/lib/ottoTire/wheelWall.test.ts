import { describe, expect, it } from 'vitest';
import { TIRE_VEHICLES } from './tireProgram';
import { armJoints, cellCycle, DEFAULT_PLAN, SIDES, type WheelBook, type WheelId } from './tireCellProgram';
import { ARM, TRACK, WALL } from './tireCellSpec';
import { STOCK_COLS, wheelPlaces, type WheelPlace } from './tireWheels';
import { advanceTireSession, IDLE_TIRE, tireCycleFor, tireWheelsOf, type TireInput, type TireSession } from './tireSession';
import {
  nextWornCell, planFor, readWheelWalls, SET_COLS, standInWheels, stockWheels, wallJobFor, wallJobOf, type WheelWallStock,
} from './wheelWall';
import { LIFT } from './tireSpec';

const wall = (newSets: [string, number][], wornSets: [string, number][] = []): WheelWallStock => ({
  newCells: 3, wornCells: 3,
  newSets: newSets.map(([vehicleId, cell]) => ({ vehicleId, cell })),
  wornSets: wornSets.map(([vehicleId, cell]) => ({ vehicleId, cell })),
});
const at = (ws: { tier: number; col: number; vehicleId: string | null }[]) =>
  ws.map((w) => `${w.tier}:${w.col}:${w.vehicleId}`).sort();

describe('OTTO-TIRE v2: the wheel walls\' stock, as OTTO-Q says it', () => {
  it('the set cells are 3 disjoint pairs of the 6 stock columns, and cell 0 is the default plan\'s', () => {
    expect(SET_COLS.flat().sort()).toEqual([...STOCK_COLS]);
    expect(SET_COLS.flat()).not.toContain(WALL.parkCol);
    expect(SET_COLS[0]).toEqual(DEFAULT_PLAN.newCol);
    expect(SET_COLS[0]).toEqual(DEFAULT_PLAN.oldCol);
  });

  it('reads the snapshot\'s wheel_walls, and says nothing when the key is absent', () => {
    expect(readWheelWalls(undefined)).toBeNull();
    expect(readWheelWalls(null)).toBeNull();
    const m = readWheelWalls([
      { stall_id: 'svc1', stall_code: 'NASH-SVC-01', new_set_cells: 3, worn_set_cells: 3,
        new_sets: [{ set_id: 'b', vehicle_id: 'B', cell: 2 }, { set_id: 'a', vehicle_id: 'A', cell: 0 },
          { set_id: 'x', vehicle_id: 'X', cell: null }, { set_id: 'y', vehicle_id: 'Y', cell: 0 }],
        worn_sets: [{ set_id: 'c', vehicle_id: 'C', cell: 1 }] },
      { stall_id: 'svc2', new_sets: [], worn_sets: [] },
      { no: 'stall' },
    ])!;
    expect([...m.keys()]).toEqual(['svc1', 'svc2']);
    // a set with no cell and a second set in one cell are left out; the rest come in cell order
    expect(m.get('svc1')).toEqual(wall([['A', 0], ['B', 2]], [['C', 1]]));
    expect(m.get('svc2')).toEqual(wall([]));
  });

  it('a replacement takes the car\'s own set\'s cell, and its old wheels go to the floor tier\'s lowest free cell', () => {
    expect(planFor(null, 'A')).toBe(DEFAULT_PLAN);
    expect(planFor(wall([['A', 0]]), 'A')).toEqual({ newCol: SET_COLS[0], oldCol: SET_COLS[0] });
    expect(planFor(wall([['B', 0], ['A', 2]], [['C', 0]]), 'A')).toEqual({ newCol: SET_COLS[2], oldCol: SET_COLS[1] });
    expect(nextWornCell(wall([], [['C', 0], ['D', 2]]))).toBe(1);
    expect(nextWornCell(wall([], [['C', 0], ['D', 1], ['E', 2]]))).toBe(0);
    // a car whose set is not in this wall: the lowest free cell, no other set's
    expect(planFor(wall([['B', 0]]), 'A').newCol).toEqual(SET_COLS[1]);
    // a page that opens after the fitting: the worn set is already in its cell, and the job's old wheels go there
    expect(planFor(wall([], [['C', 0], ['A', 1]]), 'A').oldCol).toEqual(SET_COLS[1]);
  });

  it('draws each set in its own cell, 2 wheels a side, and an empty wall empty', () => {
    expect(stockWheels(wall([]), null, null)).toEqual([]);
    expect(at(stockWheels(wall([['A', 0], ['B', 2]], [['C', 1]]), null, null))).toEqual(
      ['0:3:C', '0:5:C', '1:0:B', '1:1:B', '1:2:A', '1:4:A']);
    // a set past the wall's cells is not drawn
    expect(stockWheels({ ...wall([['A', 2]]), newCells: 2 }, null, null)).toEqual([]);
  });

  it('a set keeps its place when another set leaves the wall', () => {
    const before = stockWheels(wall([['A', 0], ['B', 1], ['C', 2]]), null, null);
    const after = stockWheels(wall([['A', 0], ['C', 2]]), null, null);
    expect(at(after)).toEqual(at(before.filter((w) => w.vehicleId !== 'B')));
  });

  it('the job\'s own wheels are the job\'s to draw: no wheel is drawn twice or lost from the snapshot before the job to the one after', () => {
    const w0 = wall([['A', 1], ['B', 0]], [['C', 0]]);
    const plan = planFor(w0, 'A');
    expect(plan).toEqual({ newCol: SET_COLS[1], oldCol: SET_COLS[1] });
    // playing: the car's set is not stock, and nothing else is drawn in the cells the job uses
    const working = stockWheels(w0, { vehicleId: 'A', job: 'replacement', state: 'working' }, plan);
    expect(at(working)).toEqual(['0:2:C', '0:4:C', '1:2:B', '1:4:B']);
    // done, and the snapshot still says the set is in the wall: the new wheels are on the car, the old ones where the job left them
    const done = stockWheels(w0, { vehicleId: 'A', job: 'replacement', state: 'done' }, plan);
    expect(at(done)).toEqual(['0:2:C', '0:3:A', '0:4:C', '0:5:A', '1:2:B', '1:4:B']);
    // the snapshot after the fitting says the same thing
    const w1 = wall([['B', 0]], [['C', 0], ['A', 1]]);
    expect(at(stockWheels(w1, { vehicleId: 'A', job: 'replacement', state: 'done' }, plan))).toEqual(at(done));
    expect(at(stockWheels(w1, null, null))).toEqual(at(done));
    // a rotation takes nothing from the stock
    expect(at(stockWheels(w0, { vehicleId: 'A', job: 'rotation', state: 'working' }, null))).toEqual(at(stockWheels(w0, null, null)));
  });

  it('the stand-in is the upper tier full, less the 2 a playing replacement takes from', () => {
    expect(standInWheels(null).map((w) => w.col)).toEqual([...STOCK_COLS]);
    expect(standInWheels({ vehicleId: 'A', job: 'replacement', state: 'working' }).map((w) => w.col))
      .toEqual(STOCK_COLS.filter((c) => !DEFAULT_PLAN.newCol.includes(c)));
    expect(standInWheels({ vehicleId: 'A', job: 'replacement', state: 'done' }).length).toBe(STOCK_COLS.length);
  });
});

const key = (p: WheelPlace) => `${p.side}:${p.id}`;
const ids = (b: WheelBook): WheelId[] => [b.head, b.hub[0], b.hub[1], ...b.cells.map((c) => c.id)].filter((x): x is WheelId => !!x);

describe('OTTO-TIRE v2: a replacement from each set cell', () => {
  const plans = SET_COLS.flatMap((n) => SET_COLS.map((o) => ({ newCol: [n[0], n[1]] as [number, number], oldCol: [o[0], o[1]] as [number, number] })));
  it.each(TIRE_VEHICLES)('$key: from every set cell to every set cell, no wheel is lost, doubled or jumps, and each ends in its cell', (v) => {
    for (const plan of plans) {
      const c = cellCycle(v, 'replacement', plan);
      expect(c.steps[0].wheels.cells).toEqual([{ id: 'NF', tier: 1, col: plan.newCol[0] }, { id: 'NR', tier: 1, col: plan.newCol[1] }]);
      c.steps.forEach((st, i) => {
        expect(ids(st.wheels).sort(), st.id).toEqual(['F', 'NF', 'NR', 'R']);
        if (i === 0 || c.steps[i - 1].wheels === st.wheels) return;
        const prev = c.steps[i - 1];
        const before = new Map(wheelPlaces(v, prev.wheels, prev.end, LIFT.serviceRise).map((p) => [key(p), p]));
        for (const p of wheelPlaces(v, st.wheels, prev.end, LIFT.serviceRise)) {
          const q = before.get(key(p))!;
          expect(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z), `${st.id} ${key(p)}`).toBeLessThan(1e-6);
        }
        // a carried wheel keeps off the floor and inside the bay
        for (const u of [0, 0.5, 1]) {
          for (const p of wheelPlaces(v, st.wheels, c.stateAt(i, u), LIFT.serviceRise).filter((x) => x.on === 'head')) {
            expect(p.y - v.tyreR, `${st.id} floor`).toBeGreaterThan(0.05);
            expect(Math.abs(p.x) + v.tyreW / 2, `${st.id} wall`).toBeLessThan(WALL.frameX0);
          }
        }
      });
      // every moment is in reach, inside each joint's limits and the track's travel, and the arm never jumps
      for (const side of SIDES) {
        let last: number[] | null = null;
        for (let i = 0; i < c.steps.length; i++) {
          for (let k = 1; k <= 4; k++) {
            const q = c.stateAt(i, k / 4);
            const j = armJoints(side, q[side]);
            j.forEach((val, n) => {
              expect(val, `${c.steps[i].id} J${n + 1}`).toBeGreaterThanOrEqual(ARM.limits[n][0]);
              expect(val, `${c.steps[i].id} J${n + 1}`).toBeLessThanOrEqual(ARM.limits[n][1]);
              if (last) expect(Math.abs(val - last[n]), `${c.steps[i].id} J${n + 1} jumps`).toBeLessThan(1.2);
            });
            expect(q[side].track).toBeGreaterThanOrEqual(TRACK.travelFrom);
            expect(q[side].track).toBeLessThanOrEqual(TRACK.travelTo);
            last = j;
          }
        }
      }
      const end = c.steps.at(-1)!.wheels;
      expect(end.hub).toEqual(['NF', 'NR']);
      expect([...end.cells].sort((a, b) => a.id.localeCompare(b.id))).toEqual([
        { id: 'F', tier: 0, col: plan.oldCol[0] }, { id: 'R', tier: 0, col: plan.oldCol[1] },
      ]);
    }
  });

  it('a session plays the plan it started with, and says when its job is done', () => {
    const v = TIRE_VEHICLES[0];
    const plan = planFor(wall([['B', 0], ['car', 2]], [['C', 0]]), 'car');
    const input: TireInput = { dt: 1, vehicleId: 'car', active: true, job: 'replacement', model: v.key, endsInS: 700, sinceS: 0, plan };
    let s: TireSession = advanceTireSession(IDLE_TIRE, input);
    expect(s.phase).toBe('working');
    expect(s.plan).toEqual(plan);
    expect(wallJobOf(s)).toEqual({ vehicleId: 'car', job: 'replacement', state: 'working' });
    // the new wheels stand in the car's own set's cell
    const cells = tireWheelsOf(s)!.places.filter((p) => p.on === 'cell' && p.side === 'W').map((p) => p.id).sort();
    expect(cells).toEqual(['NF', 'NR']);
    expect(tireCycleFor(v.key, 'replacement', plan).steps[0].wheels.cells.map((c) => c.col)).toEqual([...SET_COLS[2]]);
    // a later input with another plan does not move the job
    for (let i = 0; i < 5000 && s.phase === 'working'; i++) s = advanceTireSession(s, { ...input, plan: DEFAULT_PLAN, endsInS: null });
    expect(s.phase).toBe('home');
    expect(s.plan).toEqual(plan);
    expect(wallJobOf(s)).toEqual({ vehicleId: 'car', job: 'replacement', state: 'done' });
    // The session at home names no model. The stock is still drawn for the finished job, from the car's own model:
    // before the snapshot says the car was fitted, the worn set stands in the floor tier and the new set is not drawn
    // back in the wall (seen on run 2af0bcd9: for 2 pictures the wall showed the new set again and no worn set).
    expect(s.model).toBeNull();
    const before = wall([['B', 0], ['car', 2]], [['C', 0]]);
    const done = wallJobFor(s, (id) => (id === 'car' ? v.key : null));
    expect(done).toEqual({ vehicleId: 'car', job: 'replacement', state: 'done' });
    const drawn = stockWheels(before, done, s.plan ?? null);
    expect(drawn.filter((w) => w.vehicleId === 'car').map((w) => w.tier)).toEqual([0, 0]);
    expect(drawn.filter((w) => w.vehicleId === 'car').map((w) => w.col)).toEqual([...plan.oldCol]);
    // a car the yard has no model for keeps its wheels: its sets are drawn as OTTO-Q says them
    expect(wallJobFor(s, () => null)).toBeNull();
    // the car has gone: nothing of the job is left
    s = advanceTireSession(s, { ...input, vehicleId: null, active: false, job: null });
    expect(s).toBe(IDLE_TIRE);
    expect(wallJobOf(s)).toBeNull();
    // a seat that ends first is not a job done
    let e = advanceTireSession(IDLE_TIRE, input);
    e = advanceTireSession(e, { ...input, active: false });
    for (let i = 0; i < 100 && e.phase !== 'home'; i++) e = advanceTireSession(e, { ...input, active: false });
    expect(e.completedFor).toBe('car');
    expect(wallJobOf(e)).toBeNull();
  });
});
