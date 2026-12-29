// capacity.test.ts — the Capacity tab's reader and words: the lab's curve is read from whatever JSON carried it, never
// throws, and never turns a missing number into a 0.
import { describe, expect, it } from 'vitest';
import {
  CAPACITY_SLUG, baseLevels, ctClock, curveFromFeed, curvePoints, levelLabel, numText, rangeText, readCapacityCurve, shapePoints,
} from '@/lib/capacity';
import type { ResearchFeed } from '@/lib/ottoTwin';
import fixture from '@/components/tabs/__fixtures__/capacityCurve.twoFleets.json';

describe('readCapacityCurve', () => {
  it('reads the sites, fleet sizes, verdict and day shape', () => {
    const c = readCapacityCurve(fixture)!;
    expect(c.days).toBe(4);
    expect(c.contract_wait_min).toBe(30);
    expect(c.sites).toHaveLength(1);
    const s = c.sites[0];
    expect(baseLevels(s).map((l) => l.fleet)).toEqual([116, 200]);
    expect(s.levels[0].band).toBe('comfortable');
    expect(s.levels[1].band).toBe('broken');
    expect(s.verdict.largest_comfortable_fleet).toBe(116);
    expect(s.verdict.first_broken_fleet).toBe(200);
    expect(s.levels[0].shape?.line_for_a_post).toHaveLength(5);
  });

  it('answers null for anything that holds no fleet size to draw, and never throws', () => {
    for (const v of [null, undefined, 3, 'x', [], {}, { sites: [] }, { read_at: 'x', sites: [{ site: 'a', levels: [{ fleet: 'many' }] }] }]) {
      expect(readCapacityCurve(v)).toBeNull();
    }
  });

  it('keeps a missing number missing', () => {
    const c = readCapacityCurve({
      read_at: '2026-12-29T03:00:00Z',
      sites: [{ site: '30 posts', levels: [{ fleet: 150, band: 'strained' }], verdict: {} }],
    })!;
    const l = c.sites[0].levels[0];
    expect(l.visits_a_day).toBeNull();
    expect(l.shape).toBeNull();
    expect(c.sites[0].verdict.largest_comfortable_fleet).toBeNull();
    expect(curvePoints(c.sites[0])[0]).toMatchObject({ fleet: 150, within: null, waitP95: null, visits: null });
    expect(shapePoints(l.shape)).toEqual([]);
  });
});

describe('curveFromFeed', () => {
  const feed = (metrics: Record<string, unknown>, slug = CAPACITY_SLUG): ResearchFeed => ({
    depot_id: 'd', read_at: '2026-12-29T03:00:00Z',
    findings: [{ slug, phase: 'P4', item: 'P4.1', kind: 'measurement', status: 'measured', title: 't', summary: 's', metrics,
      evidence: null, run_ids: [], measured_at: null, updated_at: '2026-12-29T03:00:00Z' }],
  });
  it('finds the curve in the capacity finding, and only there', () => {
    expect(curveFromFeed(feed({ curve: fixture }))?.sites[0].levels).toHaveLength(2);
    expect(curveFromFeed(feed({ curve: fixture }, 'p2-capacity'))).toBeNull();
    expect(curveFromFeed(feed({}))).toBeNull();
    expect(curveFromFeed(null)).toBeNull();
  });
});

describe('words', () => {
  it('writes a range once when both ends agree, and a dash for nothing', () => {
    expect(rangeText([418, 418])).toBe('418');
    expect(rangeText([640, 655])).toBe('640–655');
    expect(rangeText([97.9, 98.4], '%')).toBe('97.9–98.4%');
    expect(rangeText(null)).toBe('—');
    expect(numText(null, ' cars')).toBe('—');
    expect(numText(1008)).toBe('1,008');
  });
  it('tells the lab day in Central time', () => {
    expect(ctClock('2026-09-01T11:00:00+00:00', 0)).toBe('6 AM');
    expect(ctClock('2026-09-01T11:00:00+00:00', 510)).toBe('2:30 PM');
  });
  it('names a what-if by its tag', () => {
    expect(levelLabel({ fleet: 200, tag: '' })).toBe('200 cars');
    expect(levelLabel({ fleet: 200, tag: 'posts50' })).toBe('200 cars (posts50)');
  });
});
