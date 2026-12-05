// ============================================================================
// siteGuard.test.ts — the canopy safety controller (siteGuard.ts) stands in each fast-charger canopy's board, every guard
// field's stop has a cable to run in from its scanner to the robots it stops, and every cable is measured.
//
// Parked item C (otto-q-core BUILD_QUEUE.md). What is asserted, in the 30-post build:
//   1. One controller in each of the 3 canopies' boards, joined to that canopy's 10 charger cabinets, 10 clean arms and
//      2 row-end scanners, and no other canopy's; its channels fit its class.
//   2. Each safety link runs from its board to its own cabinet in square legs, and stays inside a twisted-pair channel's
//      90 m of fixed cable. Each stop cable runs where its arm's network cable runs.
//   3. Every one of canopyGuard's 60 fields has a stop path. A field that stops a clean arm ends on that arm's stop cable;
//      a field wired into a cabinet travels that cabinet's safety link; a row-end field travels its own scanner cable.
//   4. The 24 fields whose stop crosses cabinets each travel 2 different stalls' lines: the cabinet the scanner hangs on,
//      and the next stall's clean arm.
// ============================================================================
import { describe, expect, it } from 'vitest';
import { canopyPlants, generateStallsV2 } from './sitePlan';
import { canopySafetyFields } from './canopyGuard';
import { armRuns } from './siteCanopy';
import { CANOPY_SAFETY_CONTROLLER, CHANNEL_FIXED_M, canopyGuardPlant, scannerStall } from './siteGuard';

const plant = canopyGuardPlant();
const square = (pts: { x: number; y: number }[]) => pts.slice(1).every((p, i) => p.x === pts[i].x || p.y === pts[i].y);

describe('the canopy safety controller', () => {
  it('stands in each fast-charger canopy\'s board, joined to that canopy\'s 10 cabinets, 10 arms and 2 row-end scanners', () => {
    expect(plant.controllers.map((c) => c.canopy)).toEqual(canopyPlants(3).map((p) => p.canopy));
    for (const c of plant.controllers) {
      const p = canopyPlants(3).find((q) => q.canopy === c.canopy)!;
      expect(c.at.x).toBeGreaterThan(p.board.x0);
      expect(c.at.x).toBeLessThan(p.board.x1);
      expect(c.at.y).toBeGreaterThan(p.board.y0);
      expect(c.at.y).toBeLessThan(p.board.y1);
      expect([c.links, c.armStops, c.rowEnds]).toEqual([10, 10, 2]);
      expect(c.links).toBeLessThanOrEqual(CANOPY_SAFETY_CONTROLLER.linksMax);
      expect(c.safeOutputsUsed).toBeLessThanOrEqual(CANOPY_SAFETY_CONTROLLER.safeOutputs);
      expect(c.safeInputsUsed).toBeLessThanOrEqual(CANOPY_SAFETY_CONTROLLER.safeInputs);
    }
  });

  it('joins every fast charger\'s cabinet once, from its own canopy\'s board, in square legs, inside a channel\'s 90 m', () => {
    const dc = generateStallsV2(30, 0).filter((s) => s.type === 'dcfc').map((s) => s.id).sort();
    expect(plant.links.map((l) => l.stall).sort()).toEqual(dc);
    for (const l of plant.links) {
      const c = plant.controllers.find((k) => k.canopy === l.canopy)!;
      expect(l.route[0]).toEqual(c.at);
      expect(square(l.route)).toBe(true);
      expect(l.cableM).toBeGreaterThan(l.routeM);
      expect(l.cableM).toBeLessThan(CHANNEL_FIXED_M);
    }
  });

  it('runs each clean arm\'s stop cable where the arm\'s network cable runs, from the same board', () => {
    const runs = new Map(armRuns().map((r) => [r.stall, r]));
    expect(plant.armStops).toHaveLength(30);
    for (const a of plant.armStops) {
      const r = runs.get(a.stall)!;
      expect(a.route).toEqual(r.route);
      expect(a.canopy).toBe(r.canopy);
      expect(a.cableM).toBeGreaterThan(a.routeM);
    }
  });

  it('runs each row-end scanner\'s cable from its post to its own canopy\'s board, in square legs', () => {
    expect(plant.rowEnds).toHaveLength(6);
    for (const r of plant.rowEnds) {
      const c = plant.controllers.find((k) => k.canopy === r.canopy)!;
      expect(r.route[r.route.length - 1]).toEqual(c.at);
      expect(square(r.route)).toBe(true);
      expect(r.cableM).toBeGreaterThan(r.routeM);
    }
  });
});

describe('every guard field\'s stop', () => {
  const fields = canopySafetyFields(generateStallsV2(30, 0));

  it('has a path for each of the 60 fields, with a measured site cable', () => {
    expect(fields).toHaveLength(60);
    expect(plant.paths).toHaveLength(60);
    for (const p of plant.paths) {
      expect(Number.isFinite(p.siteM)).toBe(true);
      expect(p.siteM).toBeGreaterThan(0);
      expect(p.lines).toContain('the canopy safety controller');
    }
  });

  it('ends on the guarded stall\'s clean arm, and goes in through the cabinet or the post the scanner is wired to', () => {
    for (const p of plant.paths) {
      expect(p.stops).toContain('clean_arm');
      expect(p.lines[p.lines.length - 1]).toBe(`CLN-SST at ${p.stall}`);
      if (p.scannerId.startsWith('row-end-')) {
        expect(p.wiredAt).toBeNull();
        expect(p.lines[0]).toBe(`scanner cable from row-end post ${p.stall}`);
      } else {
        expect(p.wiredAt).toBe(scannerStall(p.scannerId));
        expect(p.lines).toContain(`CHG-SLK at ${p.wiredAt}`);
      }
    }
  });

  it('crosses from one stall\'s cabinet to the next stall\'s clean arm on each of the 24 crossing fields', () => {
    const crossing = plant.paths.filter((p) => p.crossesCabinets);
    expect(crossing).toHaveLength(24);
    for (const p of crossing) {
      expect(p.scannerId.startsWith('cabinet-back-')).toBe(true);
      expect(p.wiredAt).not.toBe(p.stall);
      expect(p.lines).toEqual([`CHG-LSB at ${p.wiredAt}`, `CHG-SLK at ${p.wiredAt}`, 'the canopy safety controller',
                               `CLN-SST at ${p.stall}`]);
    }
  });

  it('stops a charger side\'s charge arm in its own cabinet: only the clean arm\'s stop leaves it', () => {
    const riser = plant.paths.filter((p) => p.side === 'charger');
    expect(riser).toHaveLength(30);
    for (const p of riser) {
      expect(p.stops).toEqual(['charge_arm', 'clean_arm']);
      expect(p.wiredAt).toBe(p.stall);
      expect(p.lines[0]).toBe(`CHG-LSF at ${p.stall}`);
    }
  });

  it('says how long its cables are', () => {
    const r = (xs: number[]) => [Math.min(...xs), Math.max(...xs)].map((v) => Math.round(v * 10) / 10);
    // printed for the CAD notes and the PR; the assertions above hold the shape
    console.log('[siteGuard]', JSON.stringify({
      links: r(plant.links.map((l) => l.cableM)), armStops: r(plant.armStops.map((a) => a.cableM)),
      rowEnds: r(plant.rowEnds.map((x) => x.cableM)), crossingSiteM: r(plant.paths.filter((p) => p.crossesCabinets).map((p) => p.siteM)),
    }));
    expect(plant.links.length + plant.armStops.length + plant.rowEnds.length).toBe(66);
  });
});
