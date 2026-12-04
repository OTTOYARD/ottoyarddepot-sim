import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { OPS_SHELL, tireBaySolids } from '@/lib/structurePlan';
import { TIRE_VEHICLES } from '@/lib/ottoTire/tireProgram';
import { cellCycle, cellHome, SIDES } from '@/lib/ottoTire/tireCellProgram';
import { TRACK } from '@/lib/ottoTire/tireCellSpec';
import { METRES_PER_PLAN_UNIT as M } from '@/lib/ottoChargeArm/cobotSpec';
import { paintTireCell2D, paintTireWheels2D, tireArm2D, tirePlanX, tirePlanY, tireWheels2D, TIRE_STATUS_FILL, TireCells2D, WHEELS_2D_MAX } from './TireCell2D';
import { IDLE_TIRE, type TireSession } from '@/lib/ottoTire/tireSession';
import { WALL } from '@/lib/ottoTire/tireCellSpec';

const BAYS = OPS_SHELL.bays.filter((b) => b.kind === 'service');
const mount = () => render(<svg><TireCells2D /></svg>).container;
const part = (g: Element, k: string) => g.querySelector(`[data-part="${k}"]`) as SVGElement;
const num = (el: Element, a: string) => Number(el.getAttribute(a));

describe('the wheel machines on the 2D plan', () => {
  it('draws one machine in each service bay, with a track, a wheel wall, a tool station and an arm each side', () => {
    const gs = [...mount().querySelectorAll('[data-tire-cell]')];
    expect(gs.map((g) => g.getAttribute('data-tire-cell'))).toEqual(BAYS.map((b) => b.id));
    for (const g of gs) for (const k of ['w', 'e']) {
      for (const p of ['wall', 'tools', 'car', 'arm', 'head', 'flange']) expect(part(g, `${p}-${k}`), `${p}-${k}`).toBeTruthy();
    }
  });

  it('draws the fixed parts where the site plan has their solids', () => {
    const g = mount().querySelector('[data-tire-cell]')!;
    const solids = tireBaySolids(OPS_SHELL, BAYS[0].x);
    for (const [k, w] of [['w', 'west'], ['e', 'east']] as const) {
      for (const [p, kind] of [['wall', `tire-wheel-wall-${w}`], ['tools', `tire-tool-station-${w}`]] as const) {
        const r = solids.find((s) => s.kind === kind)!.r;
        const el = part(g, `${p}-${k}`);
        const x0 = num(el, 'x'), y0 = num(el, 'y'), x1 = x0 + num(el, 'width'), y1 = y0 + num(el, 'height');
        expect(x0, kind).toBeGreaterThanOrEqual(r.x0 - 1e-6);
        expect(x1, kind).toBeLessThanOrEqual(r.x1 + 1e-6);
        expect(y0, kind).toBeCloseTo(r.y0, 6);
        expect(y1, kind).toBeCloseTo(r.y1, 6);
      }
    }
  });

  it('at home, parks each arm at the exit end with its head turned to the drive line, inside the parked solids', () => {
    const b = BAYS[0];
    const solids = tireBaySolids(OPS_SHELL, b.x);
    for (const side of SIDES) {
      const a = tireArm2D(b.x, side, cellHome());
      expect(a.carriage.y).toBeCloseTo(tirePlanY(TRACK.park), 9);
      expect(Math.abs(a.carriage.x - b.x)).toBeCloseTo(TRACK.x / M, 9);
      // the head points at the drive line
      expect(Math.abs(a.front.x - b.x)).toBeLessThan(Math.abs(a.flange.x - b.x));
      const r = solids.find((s) => s.kind === `tire-head-parked-${side === 'W' ? 'west' : 'east'}`)!.r;
      for (const p of [a.flange, a.front]) {
        expect(p.x).toBeGreaterThanOrEqual(r.x0); expect(p.x).toBeLessThanOrEqual(r.x1);
        expect(p.y).toBeGreaterThanOrEqual(r.y0); expect(p.y).toBeLessThanOrEqual(r.y1);
      }
    }
    // west is the smaller plan x
    expect(tirePlanX(b.x, 1)).toBeLessThan(b.x);
  });

  it('follows the program: each carriage stays on its track and each head goes to its wheel and to its wall', () => {
    const b = BAYS[0];
    const g = mount().querySelector('[data-tire-cell]') as SVGGElement;
    const v = TIRE_VEHICLES[0];
    const c = cellCycle(v, 'replacement');
    let nearCar = Infinity, nearWall = 0;
    c.steps.forEach((st, i) => {
      const s = c.stateAt(i, 1);
      paintTireCell2D(g, b.x, s, 'working');
      for (const k of ['w', 'e']) {
        const car = part(g, `car-${k}`);
        const mid = num(car, 'y') + num(car, 'height') / 2;
        expect(mid, st.id).toBeGreaterThanOrEqual(tirePlanY(TRACK.travelTo) - 1e-6);
        expect(mid, st.id).toBeLessThanOrEqual(tirePlanY(TRACK.travelFrom) + 1e-6);
        const reach = Math.abs(num(part(g, `head-${k}`), 'x2') - b.x) * M;
        nearCar = Math.min(nearCar, reach); nearWall = Math.max(nearWall, reach);
      }
    });
    // the head's front reaches the wheel's face (inside the car's half width) and the wall's wheels
    expect(nearCar).toBeLessThan(v.faceX + 0.1);
    expect(nearWall).toBeGreaterThan(3.5);
    expect(g.getAttribute('data-phase')).toBe('working');
    expect(part(g, 'beacon').getAttribute('fill')).toBe(TIRE_STATUS_FILL.working);
  });

  it('draws the wall\'s stock, and each wheel of a job that is off its hub, where the 3D view has them', () => {
    const bay = OPS_SHELL.bays.find((b) => b.kind === 'service')!;
    // at home: 6 stock wheels each side, in the wall's band, none of the job's
    const home = tireWheels2D(bay.x, IDLE_TIRE);
    expect(home).toHaveLength(12);
    expect(home.every((w) => !w.job)).toBe(true);
    for (const w of home) {
      const X = Math.abs(bay.x - w.x) * M;
      expect(X - (w.w * M) / 2).toBeGreaterThan(WALL.faceX - 1e-6);
      expect(X + (w.w * M) / 2).toBeLessThan(WALL.frameX0);
    }
    const v = TIRE_VEHICLES.find((x) => x.key === 'tesla_model_y')!;
    const c = cellCycle(v, 'replacement');
    const at = (id: string, u: number): TireSession => {
      const i = c.steps.findIndex((st) => st.id === id);
      const t = c.steps.slice(0, i).reduce((n, st) => n + st.seconds, 0) + c.steps[i].seconds * u;
      return { ...IDLE_TIRE, phase: 'working', vehicleId: 'car', job: 'replacement', model: v.key, t };
    };
    // a replacement: 4 stock columns a side stay, and the job's 2 new wheels a side stand in the 2 it takes from
    const start = tireWheels2D(bay.x, at('lift_up', 0.5));
    expect(start.filter((w) => !w.job)).toHaveLength(8);
    expect(start.filter((w) => w.job)).toHaveLength(4);
    // an old front wheel on its way to the wall: on each head, between the car and the wall, with the 2 new ones waiting
    const carry = tireWheels2D(bay.x, at('f_to_cell', 0.5)).filter((w) => w.job);
    expect(carry).toHaveLength(6);
    // never more than the pool
    let most = 0;
    c.steps.forEach((st) => { most = Math.max(most, tireWheels2D(bay.x, at(st.id, 0.5)).length); });
    expect(most).toBeLessThanOrEqual(WHEELS_2D_MAX);
    // and the pool takes them: one rectangle a wheel, the rest hidden
    const { container } = render(<svg><TireCells2D /></svg>);
    const g = container.querySelector<SVGGElement>(`[data-tire-cell="${bay.id}"]`)!;
    paintTireWheels2D(g, bay.x, at('f_to_cell', 0.5));
    const rects = [...g.querySelectorAll('[data-part="wheel"]')];
    expect(rects).toHaveLength(WHEELS_2D_MAX);
    expect(rects.filter((r) => r.getAttribute('visibility') === 'visible')).toHaveLength(8 + 6);
  });
});
