import { describe, expect, it } from 'vitest';
import { STATION_KINDS, type StationKind, type Subject } from './stationShots';
import { TourPlanner, shotLengthMs, SHOT_MIN_MS, SHOT_MAX_MS, STATION_SHOTS_PER_OVERVIEW } from './tourPlanner';

const none = (): Record<StationKind, Subject[]> => Object.fromEntries(STATION_KINDS.map((k) => [k, []])) as never;
const charger = (id: string, x: number, y: number): Subject => ({ x, y, heading: -Math.PI / 6, stallId: id, carId: `car-${id}` });

function play(p: TourPlanner, active: Record<StationKind, Subject[]>, n: number, absent?: ReadonlySet<StationKind>) {
  return Array.from({ length: n }, () => p.next(active, absent));
}

describe('the tour', () => {
  it('cuts every 1.9 to 2.4 seconds (Chase: "every 1.5-2 seconds", then "very slightly longer")', () => {
    expect(SHOT_MIN_MS).toBe(1900);
    expect(SHOT_MAX_MS).toBe(2400);
    for (const r of [0, 0.3, 0.999, 1, -1, 2]) {
      expect(shotLengthMs(r)).toBeGreaterThanOrEqual(1900);
      expect(shotLengthMs(r)).toBeLessThanOrEqual(2400);
    }
  });

  it('opens on the whole depot, then plays only the stations working now, in the order of a visit', () => {
    const a = none();
    a.arrival = [{ x: 203, y: 200, heading: -Math.PI / 2, carId: 'in' }];
    a.chargeArm = a.cleanArm = [charger('DCFC-03', 60.5, 116)];
    a.wash = [{ x: 186, y: 41, heading: -Math.PI / 2, stallId: 'WASH-02', carId: 'w' }];
    const kinds = play(new TourPlanner(), a, 5).map((s) => s.kind);
    expect(kinds).toEqual(['overview', 'arrival', 'chargeArm', 'cleanArm', 'wash']);
  });

  it('shows the whole depot again only after enough station shots', () => {
    const a = none();
    a.chargeArm = a.cleanArm = [charger('DCFC-03', 60.5, 116), charger('DCFC-04', 60.5, 130)];
    const kinds = play(new TourPlanner(), a, 40).map((s) => s.kind);
    const overviews = kinds.flatMap((k, i) => (k === 'overview' ? [i] : []));
    expect(overviews[0]).toBe(0);
    for (let i = 1; i < overviews.length; i++) expect(overviews[i] - overviews[i - 1] - 1).toBeGreaterThanOrEqual(STATION_SHOTS_PER_OVERVIEW);
  });

  it('never plays the same shot twice running, even with one station working', () => {
    const a = none();
    a.chargeArm = [charger('DCFC-03', 60.5, 116)];
    const shots = play(new TourPlanner(), a, 30);
    for (let i = 1; i < shots.length; i++) {
      const same = shots[i].kind === shots[i - 1].kind && shots[i].label === shots[i - 1].label
        && Math.abs(shots[i].from.yaw - shots[i - 1].from.yaw) < 1;
      expect(same, `shot ${i}`).toBe(false);
    }
    // the one charger is shot from both its angles
    expect(new Set(shots.filter((s) => s.kind === 'chargeArm').map((s) => s.from.yaw.toFixed(0))).size).toBe(2);
  });

  it('steps through the working stations of a kind, and through their angles', () => {
    const a = none();
    a.chargeArm = [charger('DCFC-01', 60.5, 88), charger('DCFC-02', 60.5, 102)];
    const arms = play(new TourPlanner(), a, 12).filter((s) => s.kind === 'chargeArm');
    expect(arms.length).toBeGreaterThanOrEqual(4);
    expect(arms.map((s) => s.label)).toEqual(arms.map((_, i) => `OTTO-CHARGE ARM · DCFC-0${(i % 2) + 1}`));
    // each stall is seen from a new angle on its next visit
    const byStall = new Map<string, string[]>();
    for (const s of arms) byStall.set(s.label, [...(byStall.get(s.label) ?? []), s.from.yaw.toFixed(0)]);
    for (const yaws of byStall.values()) if (yaws.length > 1) expect(yaws[0]).not.toBe(yaws[1]);
  });

  it('does not show the same stall on two visits running when another is working, even as the working set changes', () => {
    const p = new TourPlanner();
    const a = none();
    // another station at work, so charge-arm visits are not back to back (as on a real run)
    a.service = [{ x: 120, y: 41, heading: -Math.PI / 2, stallId: 'SVC-01', carId: 's' }];
    const set = (...ids: [string, number][]) => { a.chargeArm = ids.map(([id, y]) => charger(id, 60.5, y)); };
    const arms: string[] = [];
    // visit 1: three working; visit 2: one left, two new; visit 3: the list shrinks so n % m lands back on the last one
    const plan: [string, number][][] = [
      [['DCFC-01', 88], ['DCFC-05', 144], ['DCFC-07', 172]],
      [['DCFC-01', 88], ['DCFC-02', 102], ['DCFC-03', 116]],
      [['DCFC-02', 102], ['DCFC-03', 116]],
      [['DCFC-03', 116], ['DCFC-04', 130]],
    ];
    for (const ids of plan) {
      set(...ids);
      for (;;) { const s = p.next(a); if (s.kind === 'chargeArm') { arms.push(s.label); break; } }
    }
    for (let i = 1; i < arms.length; i++) expect(arms[i], arms.join(' > ')).not.toBe(arms[i - 1]);
  });

  it('at a robot station, takes a machine that is moving now before one that only holds its car', () => {
    const p = new TourPlanner();
    const a = none();
    a.chargeArm = [
      { ...charger('DCFC-01', 60.5, 88), robot: 'holding' },
      { ...charger('DCFC-02', 60.5, 102), robot: 'moving' },
      { ...charger('DCFC-03', 60.5, 116), robot: 'holding' },
    ];
    const arms = play(p, a, 20).filter((s) => s.kind === 'chargeArm');
    expect(arms.length).toBeGreaterThan(2);
    for (const s of arms) expect(s.label).toBe('OTTO-CHARGE ARM · DCFC-02');
    // with none moving, it steps through the ones holding
    a.chargeArm = a.chargeArm.map((s) => ({ ...s, robot: 'holding' as const }));
    const held = new Set(play(p, a, 40).filter((s) => s.kind === 'chargeArm').map((s) => s.label));
    expect(held.size).toBe(3);
  });

  it('with nothing working anywhere, tours every station as it stands (and skips one the depot does not have)', () => {
    const round = ['overview', ...STATION_KINDS.filter((k) => k !== 'l2')];
    const shots = play(new TourPlanner(), none(), round.length * 2, new Set<StationKind>(['l2']));
    expect(shots.map((s) => s.kind)).toEqual([...round, ...round]);
    // the second round shows the whole depot from its next overview framing
    expect(shots[round.length].label).toBe(shots[0].label);
    expect(shots[round.length].from.yaw).not.toBeCloseTo(shots[0].from.yaw, 0);
  });

  it('a car that is driving is ridden: the shot carries its id', () => {
    const a = none();
    a.car = [{ x: 150, y: 176.7, heading: Math.PI, carId: 'moving-1', label: 'twin-sim-001' }];
    const car = play(new TourPlanner(), a, 3).find((s) => s.kind === 'car');
    expect(car?.ride?.id).toBe('moving-1');
    expect(car?.label).toBe('Car · twin-sim-001');
  });
});
