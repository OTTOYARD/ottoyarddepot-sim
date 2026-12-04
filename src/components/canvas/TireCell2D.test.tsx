import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { OPS_SHELL, tireBaySolids } from '@/lib/structurePlan';
import { TIRE_VEHICLES } from '@/lib/ottoTire/tireProgram';
import { cellCycle, cellHome, SIDES } from '@/lib/ottoTire/tireCellProgram';
import { TRACK } from '@/lib/ottoTire/tireCellSpec';
import { METRES_PER_PLAN_UNIT as M } from '@/lib/ottoChargeArm/cobotSpec';
import { paintTireCell2D, tireArm2D, tirePlanX, tirePlanY, TIRE_STATUS_FILL, TireCells2D } from './TireCell2D';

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
});
