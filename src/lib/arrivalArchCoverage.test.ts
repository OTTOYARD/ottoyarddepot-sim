// The arrival arch's cameras and road units, held to every fleet vehicle (arrivalArchCoverage.ts).
import { describe, expect, it } from 'vitest';
import { archCoverage, HEAD_MARGIN_M } from './arrivalArchCoverage';
import { FLEET_SPECS } from './fleetModels';

describe('the arrival arch sees all of every fleet vehicle as it drives through', () => {
  const cov = archCoverage();
  it('covers all 6 vehicles', () => { expect(cov.map((c) => c.key).sort()).toEqual(FLEET_SPECS.map((s) => s.key).sort()); });
  for (const c of cov) {
    it(`${c.key}: both sides from the sills to the roof, the whole roof, the whole underbody, each tire, and under the beam`, () => {
      const f = (n: number) => n.toFixed(2);
      console.log(`ARCH ${c.key}: sides seen ${f(c.side.seen[0])}-${f(c.side.seen[1])} m of ${f(c.side.need[0])}-${f(c.side.need[1])}; `
        + `roof seen ${f(c.roof.seen[0])} to ${f(c.roof.seen[1])} of ${f(c.roof.need[0])} to ${f(c.roof.need[1])}; `
        + `underbody slot ${f(c.underbody.slot)} of ${f(c.underbody.need)}; tire ${f(c.tire.tire[0])}-${f(c.tire.tire[1])} on plate ${f(c.tire.plate[0])}-${f(c.tire.plate[1])}; headroom ${f(c.headroom)} m`);
      expect(c.side.gaps, 'a band of the side no camera sees').toEqual([]);
      expect(c.side.seen[0]).toBeLessThanOrEqual(c.side.need[0]);
      expect(c.side.seen[1]).toBeGreaterThanOrEqual(c.side.need[1]);
      expect(c.roof.seen[0]).toBeLessThanOrEqual(c.roof.need[0]);
      expect(c.roof.seen[1]).toBeGreaterThanOrEqual(c.roof.need[1]);
      expect(c.underbody.slot).toBeGreaterThanOrEqual(c.underbody.need);
      expect(c.tire.tire[0]).toBeGreaterThanOrEqual(c.tire.plate[0]);
      expect(c.tire.tire[1]).toBeLessThanOrEqual(c.tire.plate[1]);
      expect(c.headroom).toBeGreaterThanOrEqual(HEAD_MARGIN_M);
    });
  }
});
