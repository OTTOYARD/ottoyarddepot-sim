// The charging halls (structurePlan: hallDoors, hallWallRuns, hallWallSolids), held to the stalls they enclose.
// Chase, 2026-11-30: walls round each charging canopy, and a door for each stall. docs/CHARGE-HALL.md.
import { afterEach, describe, expect, it } from 'vitest';
import { CANOPIES, CHARGER_STALL_ANGLE, generateStallsV2 } from './sitePlan';
import { setChargerBuild } from './chargerBuild';
import {
  HALL_DOOR_WIDTH, HALL_WALL_T, MIN_JAMB_CLEARANCE, armBedFootprints, boxGap, boxOf, cabinetFootprints, canopyColumnSolids,
  canopyPlantSolids, hallDoors, hallRect, hallWallRuns, hallWallSolids, parkedBox, rowEndScanners, rowEndScannerSolids,
  type OBox,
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

describe('the row-end scanners at the 30-post build', () => {
  const at30 = <T,>(f: () => T): T => { setChargerBuild('dcfc30'); return f(); };

  it('stands one at each fast-charger column\'s end stall, 6 in all, inside its hall', () => {
    at30(() => {
      const sc = rowEndScanners();
      expect(sc).toHaveLength(6);
      expect(new Set(sc.map((q) => q.stallId)).size).toBe(6);
      for (const q of sc) {
        const h = hallRect(CANOPIES.find((c) => c.id === q.canopy)!);
        expect(q.x).toBeGreaterThan(h.x0 + HALL_WALL_T + 1);
        expect(q.x).toBeLessThan(h.x1 - HALL_WALL_T - 1);
        expect(q.y).toBeGreaterThan(h.y0 + HALL_WALL_T + 1);
        expect(q.y).toBeLessThan(h.y1 - HALL_WALL_T - 1);
      }
    });
  });

  it('has its end stall\'s car inside the 4.0 m protective field, in plain sight, and stands clear of everything', () => {
    at30(() => {
      const stalls = generateStallsV2().filter((s) => s.type === 'dcfc');
      const things: OBox[] = [
        ...cabinetFootprints(stalls).map((k) => k.box), ...armBedFootprints(stalls).map((k) => k.box),
        ...[...canopyColumnSolids(), ...canopyPlantSolids(), ...hallWallSolids()].map((k) => boxOf(k.r)),
      ];
      let far = 0, near = Infinity, clear = Infinity;
      for (const [i, q] of rowEndScanners().entries()) {
        const st = stalls.find((s) => s.id === q.stallId)!;
        const car = parkedBox(st.position);
        const post = boxOf(rowEndScannerSolids()[i].r);
        const toCar = boxGap(post, car);
        far = Math.max(far, toCar); near = Math.min(near, toCar);
        // its own charger is on the car's other side: this post is on the far side from it
        const own = cabinetFootprints([st])[0].box;
        expect(Math.sign(q.y - st.position.y)).toBe(-Math.sign(own.cy - st.position.y));
        // plain sight: the straight line from the post to the car's centre meets nothing before the car
        const dx = st.position.x - q.x, dy = st.position.y - q.y, len = Math.hypot(dx, dy);
        const run = Math.max(0.1, toCar - 0.2);            // the line, from just off the post to just short of the car
        const mid = (0.35 + run / 2) / len;
        const ray: OBox = { cx: q.x + dx * mid, cy: q.y + dy * mid, hl: run / 2, hw: 0.02, th: Math.atan2(dy, dx) };
        for (const t of things) expect(boxGap(ray, t), `${q.stallId} line of sight`).toBeGreaterThan(0);
        for (const t of things) clear = Math.min(clear, boxGap(post, t));
        for (const s of stalls) clear = Math.min(clear, boxGap(post, parkedBox(s.position)));
      }
      console.log(`HALL row-end scanners: to their car ${(near * M).toFixed(2)} to ${(far * M).toFixed(2)} m; nearest thing or parked car ${(clear * M).toFixed(2)} m`);
      expect(far * M).toBeLessThanOrEqual(4.0);
      expect(clear * M).toBeGreaterThanOrEqual(0.3);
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
