// The charging halls (structurePlan: hallDoors, hallWallRuns, hallWallSolids), held to the stalls they enclose.
// Chase, 2026-11-30: walls round each charging canopy, and a door for each stall. docs/CHARGE-HALL.md.
import { afterEach, describe, expect, it } from 'vitest';
import { CANOPIES, CHARGER_STALL_ANGLE, generateStallsV2 } from './sitePlan';
import { setChargerBuild } from './chargerBuild';
import {
  HALL_DOOR_WIDTH, HALL_WALL_T, MIN_JAMB_CLEARANCE, armBedFootprints, boxGap, boxOf, cabinetFootprints, canopyColumnSolids,
  canopyPlantSolids, hallDoors, hallRect, hallWallRuns, hallWallSolids, parkedBox,
} from './structurePlan';
import { CAR_WIDTH } from '@/engine/motion/traffic';
import { METRES_PER_PLAN_UNIT as M } from '@/lib/ottoChargeArm/cobotSpec';

afterEach(() => { setChargerBuild('as_built'); });

describe('the charging halls at the 30-post build', () => {
  const at30 = <T,>(f: () => T): T => { setChargerBuild('dcfc30'); return f(); };

  it('gives each of the 30 fast-charger stalls one door, in its own hall, on its own side', () => {
    const { stalls, doors } = at30(() => ({ stalls: generateStallsV2().filter((s) => s.type === 'dcfc'), doors: hallDoors() }));
    expect(stalls).toHaveLength(30);
    expect(doors.map((d) => d.stallId).sort()).toEqual(stalls.map((s) => s.id).sort());
    for (const d of doors) {
      const s = stalls.find((q) => q.id === d.stallId)!;
      const c = CANOPIES.find((q) => q.id === d.canopy)!;
      expect(d.side).toBe(s.position.x < c.cx ? 'W' : 'E');
      const h = hallRect(c);
      expect(d.x).toBe(d.side === 'W' ? h.x0 : h.x1);
      expect(d.y1 - d.y0).toBeCloseTo(4.2 / M, 9);
      expect(d.y0).toBeGreaterThan(h.y0 + HALL_WALL_T);
      expect(d.y1).toBeLessThan(h.y1 - HALL_WALL_T);
    }
  });

  it('opens each door wide enough for a car on its stall\'s axis, with the depot\'s jamb clearance each side', () => {
    // the body's slice of the wall line, driving along an axis at CHARGER_STALL_ANGLE to the wall
    const slice = CAR_WIDTH / Math.sin((CHARGER_STALL_ANGLE * Math.PI) / 180);
    const spare = (HALL_DOOR_WIDTH - slice) / 2;
    console.log(`HALL door ${(HALL_DOOR_WIDTH * M).toFixed(2)} m, the body's slice ${(slice * M).toFixed(2)} m, ${(spare * M).toFixed(2)} m spare each side`);
    expect(spare).toBeGreaterThanOrEqual(MIN_JAMB_CLEARANCE);
  });

  it('leaves a wall of 2.4 m or more between 2 doors, and at each end of a row', () => {
    at30(() => {
      let least = Infinity;
      for (const c of CANOPIES) for (const side of ['W', 'E'] as const) {
        const runs = hallWallRuns(c, side);
        expect(runs).toHaveLength(6);                      // 5 doors: 4 piers and the 2 ends
        for (const [a, b] of runs) least = Math.min(least, b - a);
      }
      console.log(`HALL narrowest wall between doors ${(least * M).toFixed(2)} m`);
      expect(least * M).toBeGreaterThanOrEqual(2.4);
    });
  });

  it('keeps every wall off every parked car, charger, arm bed, spine column and canopy plant', () => {
    at30(() => {
      const walls = hallWallSolids().map((w) => ({ kind: w.kind, box: boxOf(w.r) }));
      expect(walls).toHaveLength(3 * (2 + 12));
      const stalls = generateStallsV2().filter((s) => s.type === 'dcfc');
      let car = Infinity, thing = Infinity, at = '';
      for (const w of walls) {
        for (const s of stalls) { const g = boxGap(w.box, parkedBox(s.position)); if (g < car) { car = g; at = `${w.kind} / ${s.id}`; } }
        for (const k of cabinetFootprints(stalls)) thing = Math.min(thing, boxGap(w.box, k.box));
        for (const k of armBedFootprints(stalls)) thing = Math.min(thing, boxGap(w.box, k.box));
        for (const k of [...canopyColumnSolids(), ...canopyPlantSolids()]) thing = Math.min(thing, boxGap(w.box, boxOf(k.r)));
      }
      console.log(`HALL nearest wall to a parked car ${(car * M).toFixed(2)} m (${at}); to a charger, bed, column or plant ${(thing * M).toFixed(2)} m`);
      expect(car * M).toBeGreaterThanOrEqual(1.0);         // a parked car's tail to the door line
      expect(thing).toBeGreaterThan(0);
    });
  });
});

describe('the charging halls at the as-built depot (10 fast chargers, 30 standard)', () => {
  it('still gives every charger stall a door: where standard stalls stand closer than a door is wide, the doors join', () => {
    const stalls = generateStallsV2().filter((s) => s.type === 'dcfc' || s.type === 'l2');
    expect(hallDoors()).toHaveLength(stalls.length);
    for (const c of CANOPIES) for (const side of ['W', 'E'] as const) {
      for (const [a, b] of hallWallRuns(c, side)) expect(b - a).toBeGreaterThanOrEqual(1.0);   // no sliver of wall is built
    }
  });
});
