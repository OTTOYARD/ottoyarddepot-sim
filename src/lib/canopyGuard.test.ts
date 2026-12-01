// The charging halls' safety scanners, held to what they can see (canopyGuard.ts; docs/ROBOT-VISION.md section 2).
import { afterEach, describe, expect, it } from 'vitest';
import { setChargerBuild } from './chargerBuild';
import { canopySafetyFields, guardCoverage, guardScanners, SIDE_SAMPLES } from './canopyGuard';
import { cabinetBackScanners, rowEndScanners } from './structurePlan';

afterEach(() => { setChargerBuild('as_built'); });

describe('the safety scanners at the 30-post build', () => {
  it('are 30 on the arms\' risers, 24 on cabinet backs and 6 at the rows\' ends', () => {
    setChargerBuild('dcfc30');
    const sc = guardScanners();
    const n = (k: string) => sc.filter((q) => q.kind === k).length;
    expect([n('riser'), n('cabinet_back'), n('row_end')]).toEqual([30, 24, 6]);
    expect(cabinetBackScanners()).toHaveLength(24);
    expect(rowEndScanners()).toHaveLength(6);
  });

  it('see both sides of every car: its charger side all along, its far side at 8 of 9 points or more', () => {
    setChargerBuild('dcfc30');
    const cov = guardCoverage();
    expect(cov).toHaveLength(30);
    const charger = Math.min(...cov.map((c) => c.chargerSide.seen));
    const far = Math.min(...cov.map((c) => c.farSide.seen));
    console.log(`GUARD charger side: least ${charger} of ${SIDE_SAMPLES} points seen; far side: least ${far} of ${SIDE_SAMPLES}`);
    for (const c of cov) {
      expect(c.chargerSide.seen, `${c.stallId} charger side`).toBe(SIDE_SAMPLES);
      expect(c.farSide.seen, `${c.stallId} far side`).toBeGreaterThanOrEqual(SIDE_SAMPLES - 1);
    }
  });

  it('still see every far side with each cabinet-back scanner 0.31 m either way along its car (where the CAD hangs it)', () => {
    setChargerBuild('dcfc30');
    for (const along of [-0.31, 0.31]) {
      const far = Math.min(...guardCoverage(undefined, { cabinetBackAlongM: along }).map((c) => c.farSide.seen));
      console.log(`GUARD cabinet-back scanners ${along > 0 ? '+' : ''}${along} m along the car: far side least ${far} of ${SIDE_SAMPLES}`);
      expect(far).toBeGreaterThanOrEqual(SIDE_SAMPLES - 1);
    }
  });

  it('would leave 24 far sides unseen without the cabinet-back scanners (the design as approved on 2026-11-22)', () => {
    // Kept as a measurement of why the cabinet backs exist: the next stall's riser scanner faces its own car, and its
    // own cabinet stands between it and this car's far side.
    setChargerBuild('dcfc30');
    const cov = guardCoverage(undefined, { withoutCabinetBacks: true });
    const blind = cov.filter((c) => c.farSide.seen < SIDE_SAMPLES / 2);
    console.log(`GUARD without cabinet backs: ${blind.length} far sides seen at fewer than half their points`);
    expect(blind).toHaveLength(24);
  });

  it('give the canopy safety controller one field for each side of each car, each from a scanner that sees it', () => {
    setChargerBuild('dcfc30');
    const fields = canopySafetyFields();
    expect(fields).toHaveLength(60);
    const stalls = new Set(fields.map((f) => f.stallId));
    expect(stalls.size).toBe(30);
    for (const id of stalls) {
      const mine = fields.filter((f) => f.stallId === id);
      expect(mine.map((f) => f.side).sort(), id).toEqual(['charger', 'far']);
      // the clean arm works both sides, so a person on either side stops it; the charge arm only the charger side
      expect(mine.filter((f) => f.stops.includes('clean_arm'))).toHaveLength(2);
      expect(mine.filter((f) => f.stops.includes('charge_arm')).map((f) => f.side)).toEqual(['charger']);
    }
    for (const f of fields) expect(f.seen, `${f.scannerId} on ${f.stallId} ${f.side}`).toBeGreaterThanOrEqual(SIDE_SAMPLES - 1);
    // each scanner guards one side of one car
    expect(new Set(fields.map((f) => f.scannerId)).size).toBe(60);
    const crossing = fields.filter((f) => f.crossesCabinets).length;
    console.log(`GUARD controller: 60 fields; ${crossing} cross from one stall's cabinet to the next stall's clean arm`);
    expect(crossing).toBe(24);
  });
});
