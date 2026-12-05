import { describe, expect, it } from 'vitest';
import { TIRE_VEHICLES, type TireJob } from './tireProgram';
import { cellCycle, DEFAULT_PLAN, type WheelBook, type WheelId } from './tireCellProgram';
import { WALL } from './tireCellSpec';
import { cellPlace, stockCols, STOCK_COLS, wheelPlaces, type WheelPlace } from './tireWheels';
import { carWheelsOf, IDLE_TIRE, tireWheelsOf, type TireSession } from './tireSession';
import { LIFT } from './tireSpec';

const JOBS: TireJob[] = ['replacement', 'rotation'];
const key = (p: WheelPlace) => `${p.side}:${p.id}`;
const ids = (b: WheelBook): WheelId[] => [b.head, b.hub[0], b.hub[1], ...b.cells.map((c) => c.id)].filter((x): x is WheelId => !!x);

describe('OTTO-TIRE v2: where every wheel is', () => {
  it.each(TIRE_VEHICLES.flatMap((v) => JOBS.map((job) => ({ v, job, name: `${v.key} ${job}` }))))(
    '$name: no wheel is lost, doubled or jumps at any step', ({ v, job }) => {
      const c = cellCycle(v, job);
      const want = job === 'replacement' ? ['F', 'NF', 'NR', 'R'] : ['F', 'R'];
      let worst = 0;
      c.steps.forEach((st, i) => {
        // every wheel of the job is in exactly one place
        expect(ids(st.wheels).sort(), st.id).toEqual(want);
        if (i === 0) return;
        const prev = c.steps[i - 1];
        if (prev.wheels === st.wheels) return;
        // at a change, each wheel is where it was: the state is the same, only its holder changed
        const rise = LIFT.serviceRise;
        const before = new Map(wheelPlaces(v, prev.wheels, prev.end, rise).map((p) => [key(p), p]));
        for (const p of wheelPlaces(v, st.wheels, prev.end, rise)) {
          const q = before.get(key(p))!;
          const d = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
          const turn = Math.hypot(p.nx - q.nx, p.nz - q.nz);
          worst = Math.max(worst, d);
          expect(d, `${st.id} ${key(p)} moved ${d.toFixed(4)} m`).toBeLessThan(1e-6);
          expect(turn, `${st.id} ${key(p)} turned`).toBeLessThan(1e-6);
        }
      });
      expect(worst).toBeLessThan(1e-6);
    });

  it.each(TIRE_VEHICLES)('$key: a replacement ends with the new wheels on the hubs and the old ones in the floor tier', (v) => {
    const end = cellCycle(v, 'replacement').steps.at(-1)!.wheels;
    expect(end.hub).toEqual(['NF', 'NR']);
    expect(end.head).toBeNull();
    expect([...end.cells].sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: 'F', tier: 0, col: DEFAULT_PLAN.oldCol[0] }, { id: 'R', tier: 0, col: DEFAULT_PLAN.oldCol[1] },
    ]);
  });

  it.each(TIRE_VEHICLES)('$key: a rotation ends with each side\'s wheels on the other axle and the wall as it was', (v) => {
    const c = cellCycle(v, 'rotation');
    const end = c.steps.at(-1)!.wheels;
    expect(end.hub).toEqual(['R', 'F']);
    expect(end.cells).toEqual([]);
    // the front wheel waits in the waiting cell, and nowhere else in the wall
    const waited = c.steps.flatMap((s) => s.wheels.cells);
    expect(waited.length).toBeGreaterThan(0);
    for (const w of waited) expect(w).toEqual({ id: 'F', tier: 1, col: WALL.parkCol });
  });

  it.each(TIRE_VEHICLES)('$key: a carried wheel keeps off the floor and inside the bay, and the 2 sides mirror', (v) => {
    for (const job of JOBS) {
      const c = cellCycle(v, job);
      c.steps.forEach((st, i) => {
        for (const u of [0, 0.25, 0.5, 0.75, 1]) {
          const ps = wheelPlaces(v, st.wheels, c.stateAt(i, u), LIFT.serviceRise);
          for (const p of ps.filter((x) => x.on === 'head')) {
            expect(p.y - v.tyreR, `${st.id} floor`).toBeGreaterThan(0.05);
            expect(Math.abs(p.x) + v.tyreW / 2, `${st.id} wall`).toBeLessThan(WALL.frameX0);
            const other = ps.find((x) => x.on === 'head' && x.side !== p.side)!;
            expect(other.x).toBeCloseTo(-p.x, 9);
            expect(other.z).toBeCloseTo(p.z, 9);
            expect(other.y).toBeCloseTo(p.y, 9);
          }
        }
      });
    }
  });

  it('the stand-in stock leaves the cells a replacement takes from to the job\'s own wheels', () => {
    expect(STOCK_COLS).toEqual([0, 1, 2, 3, 4, 5]);
    expect(stockCols(null)).toEqual(STOCK_COLS);
    expect(stockCols('rotation')).toEqual(STOCK_COLS);
    expect(stockCols('replacement')).toEqual(STOCK_COLS.filter((c) => !DEFAULT_PLAN.newCol.includes(c)));
    // a stock wheel stands where a new wheel of the same size does
    const v = TIRE_VEHICLES[0];
    const a = cellPlace('W', 1, 4, v.tyreR, v.tyreW, 'stock');
    const b = wheelPlaces(v, cellCycle(v, 'replacement').steps[0].wheels, cellCycle(v, 'replacement').steps[0].end, 0)
      .find((p) => p.side === 'W' && p.id === 'NF')!;
    expect([a.x, a.y, a.z]).toEqual([b.x, b.y, b.z]);
  });

  it('a session shows the car\'s hubs bare only while a wheel is off them', () => {
    const v = TIRE_VEHICLES.find((x) => x.key === 'tesla_model_y')!;
    const c = cellCycle(v, 'replacement');
    const tOf = (id: string, u: number) => {
      const i = c.steps.findIndex((s) => s.id === id);
      return c.steps.slice(0, i).reduce((t, s) => t + s.seconds, 0) + c.steps[i].seconds * u;
    };
    const at = (id: string, u = 0.5): TireSession => ({ ...IDLE_TIRE, phase: 'working', vehicleId: 'car', job: 'replacement', model: v.key, t: tOf(id, u) });
    expect(carWheelsOf(IDLE_TIRE)).toEqual({ drop: 0, bare: [false, false] });
    expect(tireWheelsOf(IDLE_TIRE)).toBeNull();
    expect(carWheelsOf(at('f_unbolt')).bare).toEqual([false, false]);
    expect(carWheelsOf(at('f_pull')).bare).toEqual([true, false]);
    expect(carWheelsOf(at('f_new_take_out')).bare).toEqual([true, false]);
    expect(carWheelsOf(at('f_torque')).bare).toEqual([false, false]);
    expect(carWheelsOf(at('r_to_cell')).bare).toEqual([false, true]);
    expect(carWheelsOf(at('lift_down', 1)).bare).toEqual([false, false]);
    // on the lift the wheels hang on their suspension, and the hub's wheel is at the height the head works at
    const w = tireWheelsOf(at('f_unbolt'))!;
    expect(carWheelsOf(at('f_unbolt')).drop).toBeGreaterThan(0);
    for (const p of w.places.filter((x) => x.on === 'hub')) expect(p.y).toBeCloseTo(v.centreY, 6);
    expect(w.places).toHaveLength(8);
    // a seat that ended early: the machine goes home, and the car is drawn on all its wheels
    expect(tireWheelsOf({ ...at('f_pull'), phase: 'finishing' })).toBeNull();
    expect(carWheelsOf({ ...at('f_pull'), phase: 'finishing' }).bare).toEqual([false, false]);
  });
});
