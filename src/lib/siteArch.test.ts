// The arrival inspection arch's supply, network and road conduits (siteArch.ts), on the 30-post build's site plan.
import { describe, expect, it } from 'vitest';
import { ARCH_SUPPLY, archBoard, archFeed, archLoadKva, exitArchFeed } from './siteArch';
import { canopyBoards, canopyKeepOuts } from './siteCanopy';
import { feederKeepOuts } from './siteFeeders';
import { ARRIVAL_ARCH, EXIT_ARCH, arrivalArchPedestal, canopyPlants } from './sitePlan';

const f = archFeed();

describe('the arrival arch\'s supply, from the nearest canopy board', () => {
  it('comes from canopy C\'s board, the nearest, and crosses no building or yard', () => {
    expect(f.board).toBe('C');
    expect(archBoard(canopyPlants(3)).canopy).toBe('C');
    for (let i = 1; i < f.route.length; i++) {
      const a = f.route[i - 1], q = f.route[i];
      expect(a.x === q.x || a.y === q.y, `leg ${i}`).toBe(true);
      const x0 = Math.min(a.x, q.x), x1 = Math.max(a.x, q.x), y0 = Math.min(a.y, q.y), y1 = Math.max(a.y, q.y);
      for (const k of [...feederKeepOuts(), ...canopyKeepOuts()]) {
        expect(x1 > k.x0 && x0 < k.x1 && y1 > k.y0 && y0 < k.y1, `crosses the ${k.name}`).toBe(false);
      }
    }
    console.log(`ARCH FEED from board ${f.board}: route ${f.routeM.toFixed(1)} m, conductor ${f.feedM.toFixed(1)} m of ${f.conductor} `
      + `(${f.ampacity} A at 75 C against ${f.designAmps.toFixed(1)} A), drop ${f.dropPct.toFixed(2)} %; Cat 6A ${f.networkM.toFixed(1)} m; `
      + `load ${f.loadKva.toFixed(2)} kVA on a ${ARCH_SUPPLY.transformerKva} kVA transformer; road conduits `
      + f.roadConduits.map((c) => `${c.to} ${c.m.toFixed(2)} m`).join(', '));
  });

  it('carries the transformer\'s full primary current, inside the board\'s breaker, and drops under 3 %', () => {
    expect(f.ampacity).toBeGreaterThanOrEqual(f.designAmps);
    expect(ARCH_SUPPLY.breakerA).toBeGreaterThanOrEqual(1.25 * f.designAmps);
    expect(f.dropPct).toBeLessThan(3);
    expect(f.feedM).toBeGreaterThan(f.routeM);
    // the transformer carries the arch's load with room: at most 80 % of its rating
    expect(archLoadKva()).toBeLessThanOrEqual(0.8 * ARCH_SUPPLY.transformerKva);
  });

  it('keeps its network inside a twisted-pair channel\'s 90 m of fixed cable', () => {
    expect(f.networkM).toBeLessThan(90);
  });

  it('adds each gate arch\'s load to the board nearest its pedestal, and every board\'s feed still drops under 3 % on the one size', () => {
    const boards = canopyBoards();
    const plants = canopyPlants(3);
    for (const b of boards) {
      const n = [ARRIVAL_ARCH, EXIT_ARCH].filter((a) => archBoard(plants, a).canopy === b.canopy).length;
      expect(b.archKva, b.canopy).toBeCloseTo(n * archLoadKva(), 9);
    }
    expect(boards.find((b) => b.canopy === 'C')!.archKva).toBeCloseTo(archLoadKva(), 9);
    expect(boards.reduce((s, b) => s + b.archKva, 0)).toBeCloseTo(2 * archLoadKva(), 9);
    expect(new Set(boards.map((b) => b.conductor)).size).toBe(1);
    for (const b of boards) expect(b.dropPct, b.canopy).toBeLessThan(3);
  });

  it('runs short conduits from the pedestal to the units in the road', () => {
    expect(f.roadConduits.map((c) => c.to)).toEqual(['underbody unit', 'west tire plate', 'east tire plate']);
    for (const c of f.roadConduits) expect(c.m, c.to).toBeGreaterThan(0.1);
    for (const c of f.roadConduits) expect(c.m, c.to).toBeLessThan(5);
  });
});

describe('the arrival arch\'s pedestal', () => {
  it('stands south of the west leg, toward the gate, and no further into the lane than the leg', () => {
    const p = arrivalArchPedestal();
    const legX1 = ARRIVAL_ARCH.cx - ARRIVAL_ARCH.clear / 2;
    expect(p.x1).toBeLessThanOrEqual(legX1);
    expect(p.y0).toBeGreaterThan(ARRIVAL_ARCH.cy + ARRIVAL_ARCH.depth / 2);
    expect(p.h).toBeLessThan(ARRIVAL_ARCH.head);
  });
});

describe('the exit arch\'s supply, from the canopy board nearest its pedestal', () => {
  const e = exitArchFeed();

  it('crosses no building or yard, and carries its load with the arrival arch\'s margins', () => {
    for (let i = 1; i < e.route.length; i++) {
      const a = e.route[i - 1], q = e.route[i];
      expect(a.x === q.x || a.y === q.y, `leg ${i}`).toBe(true);
      const x0 = Math.min(a.x, q.x), x1 = Math.max(a.x, q.x), y0 = Math.min(a.y, q.y), y1 = Math.max(a.y, q.y);
      for (const k of [...feederKeepOuts(), ...canopyKeepOuts()]) {
        expect(x1 > k.x0 && x0 < k.x1 && y1 > k.y0 && y0 < k.y1, `crosses the ${k.name}`).toBe(false);
      }
    }
    expect(e.ampacity).toBeGreaterThanOrEqual(e.designAmps);
    expect(e.dropPct).toBeLessThan(3);
    expect(e.networkM).toBeLessThan(90);
    console.log(`EXIT ARCH FEED from board ${e.board}: route ${e.routeM.toFixed(1)} m, conductor ${e.feedM.toFixed(1)} m of ${e.conductor} `
      + `(${e.ampacity} A at 75 C against ${e.designAmps.toFixed(1)} A), drop ${e.dropPct.toFixed(2)} %; Cat 6A ${e.networkM.toFixed(1)} m; `
      + `road conduits ` + e.roadConduits.map((c) => `${c.to} ${c.m.toFixed(2)} m`).join(', '));
  });

  it('runs short conduits from its pedestal to its units in the road, which lie south of it', () => {
    expect(e.roadConduits.map((c) => c.to)).toEqual(['underbody unit', 'west tire plate', 'east tire plate']);
    for (const c of e.roadConduits) expect(c.m, c.to).toBeGreaterThan(0.1);
    for (const c of e.roadConduits) expect(c.m, c.to).toBeLessThan(5);
    // the same machine, mirrored along the lane: the same conduit lengths as the arrival arch's
    expect(e.roadConduits.map((c) => c.m.toFixed(3))).toEqual(f.roadConduits.map((c) => c.m.toFixed(3)));
  });
});
