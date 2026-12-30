// capacity.test.ts: the Capacity tab's reader and words. The lab's table is read from whatever JSON carried it, never
// throws, and never turns a missing number into a 0. The fixture's numbers are made up.
import { describe, expect, it } from 'vitest';
import {
  CAPACITY_SLUG, availability, capacityFromFeed, carsText, curvePoints, headLevel, hourRows, longestWait, numText, otherRules, percentText, readCapacity, usualLevels,
} from '@/lib/capacity';
import type { ResearchFeed } from '@/lib/ottoTwin';
import fixture from '@/components/tabs/__fixtures__/capacity.twoKinds.json';

const cap = readCapacity(fixture)!, [mild, cold] = cap.days;

describe('readCapacity', () => {
  it('reads the site, the standard, the days and the many cars at once', () => {
    expect(cap.site).toEqual({ posts: 30, wash_bays: 3, service_bays: 2 });
    expect([cap.standard_min, cap.pass_pct]).toEqual([30, 95]);
    expect(cap.days.map((d) => [d.kind, d.largest, d.first_that_fails, d.few])).toEqual([['mild weekday', 410, 510, 310], ['January Saturday', null, 210, null]]);
    expect([mild.bay, cold.bay]).toEqual([{ n: 38, within: 92.1, max: 64, planned: 12 }, null]);
    expect(usualLevels(mild).map((l) => l.fleet)).toEqual([310, 410, 410, 510]);
    expect(cap.surge.map((s) => s.cars)).toEqual([31, 62]);
    expect(usualLevels(mild).map((l) => [l.mwh_a_day, l.peak_kw])[0]).toEqual([20.5, 2440]);
    expect(cap.assumes).toHaveLength(2);
  });

  it('reads the long calculation of the service bays, smallest fleet first, and keeps a size at which they cannot keep up', () => {
    expect([cap.bays?.days, cap.bays?.largest]).toEqual([1500, 450]);
    expect(cap.bays?.sizes.map((s) => [s.fleet, s.late, s.jobs])).toEqual([[310, 0.6, 7.1], [410, 3.1, 9.4], [510, 7.9, 11.8], [610, 100, null]]);
    for (const bays of [undefined, null, 3, {}, { days: 1500 }, { days: 1500, sizes: [] }, { days: 1500, sizes: [{ fleet: 310 }] }, { sizes: fixture.bays.sizes }])
      expect(readCapacity({ ...fixture, bays })?.bays).toBeNull();
  });

  it('answers null for anything that holds no day to draw, and never throws', () => {
    const day = { kind: 'mild weekday', levels: [{ fleet: 'many', run: 'x', pass: true }] };
    for (const v of [null, undefined, 3, 'x', [], {}, { days: [] }, { read_at: 'x', days: [] }, { read_at: 'x', days: [day] }, { days: mild }]) expect(readCapacity(v)).toBeNull();
  });

  it('keeps a missing number missing', () => {
    const c = readCapacity({ read_at: '2026-12-30T03:00:00Z', days: [{ kind: 'mild weekday', levels: [{ fleet: 150, run: 'r', pass: true }] }] })!;
    const d = c.days[0], l = d.levels[0];
    expect([d.few, d.bay, d.largest, d.air_c, l.charge, l.visits, l.rider_hours_met, l.mwh_a_day, l.peak_kw, c.site, c.bays]).toEqual(Array(11).fill(null));
    expect(l.hours).toEqual({});
    expect([availability(l), longestWait(l)]).toEqual([null, null]);
    expect(hourRows(l)).toEqual([]);
    expect(curvePoints(d)).toEqual([{ fleet: 150, pass: true, avg: null, p95: null, max: null }]);
  });
});

describe('capacityFromFeed', () => {
  const feed = (metrics: Record<string, unknown>, slug = CAPACITY_SLUG): ResearchFeed => ({
    depot_id: 'd', read_at: '2026-12-30T03:00:00Z',
    findings: [{ slug, phase: 'P4', item: 'P4.1', kind: 'measurement', status: 'measured', title: 't', summary: 's', metrics,
      evidence: null, run_ids: [], measured_at: null, updated_at: '2026-12-30T03:00:00Z' }],
  });
  it('finds the table in the capacity finding, and only there', () => {
    expect(capacityFromFeed(feed({ capacity: fixture }))?.days).toHaveLength(2);
    expect(capacityFromFeed(feed({ capacity: fixture }, 'p2-capacity'))).toBeNull();
    expect(capacityFromFeed(feed({}))).toBeNull();
    expect(capacityFromFeed(null)).toBeNull();
  });
});

describe('what the tab works out', () => {
  it('stands on the largest fleet that meets the standard, or the smallest tested when none does', () => {
    expect(headLevel(mild)?.fleet).toBe(410);
    expect(headLevel(cold)?.fleet).toBe(210);
  });
  it('draws one point for each fleet size, the worse of two seeds, and no other rules', () => {
    expect(curvePoints(mild)).toEqual([
      { fleet: 310, pass: true, avg: 0.4, p95: 2, max: 11 }, { fleet: 410, pass: true, avg: 2.2, p95: 10, max: 27 }, { fleet: 510, pass: false, avg: 14.2, p95: 48, max: 71 },
    ]);
  });
  it('takes the verdict of a size from the lab, which judges all its days together', () => {
    const one = mild.levels.map((l) => (l.fleet === 410 && l.run === usualLevels(mild)[1].run ? { ...l, pass: false } : l));
    expect(curvePoints({ ...mild, levels: one }).map((p) => p.pass)).toEqual([true, true, false]);
    expect(curvePoints({ ...mild, levels: one, sizes: [] }).map((p) => p.pass)).toEqual([true, false, false]);
  });
  it('gives each other rule its largest fleet that meets the standard, or the size that does not', () => {
    expect(otherRules(mild)).toEqual([{ arm: 'charged to 90%', largest: 510, failed: null }, { arm: 'battery only', largest: null, failed: 310 }]);
    expect(otherRules(cold)).toEqual([]);
  });
  it('counts a car that is out or ready as one that can take a rider, and leaves out what rounds to 0', () => {
    const l = headLevel(mild)!;
    expect(availability(l)).toBe(93);
    expect(hourRows(l).map((r) => r.kind)).toEqual(['out', 'ready', 'charging', 'home', 'work', 'waiting']);
    expect(longestWait(l)).toBe(24);
  });
});

describe('words', () => {
  it('writes a dash for nothing, and thousands with a comma', () => {
    expect([numText(null, ' min'), numText(1008), numText(2.04, ' min'), carsText(null), carsText(1), carsText(1200)]).toEqual(['—', '1,008', '2 min', '—', '1 car', '1,200 cars']);
  });
  it('does not call a day with a miss 100%', () => {
    expect([percentText(100), percentText(99.97), percentText(99.6), percentText(null)]).toEqual(['100%', 'over 99.9%', '99.6%', '—']);
  });
});
