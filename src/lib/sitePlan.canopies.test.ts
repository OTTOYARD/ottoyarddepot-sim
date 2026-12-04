import { afterEach, describe, it, expect } from 'vitest';
import { CANOPIES, COLLECTOR_PAINT, EGRESS, GAP_LANES, LIGHT_POLES, LIGHT_POLE_FOOTING_R, SOUTH_LANE_Y, gapLaneX, generateStallsV2 } from './sitePlan';
import { setChargerBuild } from './chargerBuild';
import { hallRect } from './structurePlan';
import { buildDepotLanes } from '@/engine/motion/LaneGraph';
import { METRES_PER_PLAN_UNIT as M } from '@/lib/ottoChargeArm/cobotSpec';

/**
 * THE CANOPIES ARE SPREAD WEST (Chase, 2026-12-03):
 *   "the charging columns are too close together. The far 'left' charging enclosure needs to be shifted further left
 *    into the open space. and then the middle column/structure can then move over as well. Probably need to at least
 *    double the space in between them, and then make sure the lines on the ground are correct."
 *
 * Before: canopy A's roof at x 88..118, B's at 135..165, C's at 182..212, and the halls' walls (2.5u outside each roof
 * edge) 12.0u (5.7 m) apart in both gaps. The lane between A and B stood at 126.5, 26.5u east of the exit gate's line.
 */
const HALL_GAP_BEFORE = 12.0;

afterEach(() => { setChargerBuild('as_built'); });

const [A, B, C] = CANOPIES;
const gap = (west: typeof A, east: typeof A) => hallRect(east).x0 - hallRect(west).x1;
/** the lanes either side of each canopy, west to east */
const LANES = [GAP_LANES.westOfA, GAP_LANES.AB, GAP_LANES.BC, GAP_LANES.eastOfC];

describe('the canopies, spread west', () => {
  it('stand at least twice as far apart as they did, hall wall to hall wall', () => {
    const ab = gap(A, B), bc = gap(B, C);
    console.log(`CANOPIES hall gaps: A-B ${ab.toFixed(1)}u (${(ab * M).toFixed(1)} m), B-C ${bc.toFixed(1)}u (${(bc * M).toFixed(1)} m); before ${HALL_GAP_BEFORE}u (${(HALL_GAP_BEFORE * M).toFixed(1)} m)`);
    expect(ab).toBeGreaterThanOrEqual(2 * HALL_GAP_BEFORE);
    expect(bc).toBeGreaterThanOrEqual(2 * HALL_GAP_BEFORE);
    expect(ab).toBeCloseTo(30.0, 9);
    expect(bc).toBeCloseTo(29.5, 9);
  });

  it('moved A and B only: C keeps its place beside the temp block, and every canopy keeps its size', () => {
    expect(C).toMatchObject({ cx: 197, x: 182 });
    expect(A.x).toBeLessThan(88);
    expect(B.x).toBeLessThan(135);
    for (const c of CANOPIES) {
      expect(c).toMatchObject({ w: 30, y: 80, h: 84 });
      expect(c.cx).toBe(c.x + c.w / 2);
    }
  });

  it('keeps each lane between two canopies on the middle of its gap', () => {
    expect(GAP_LANES.AB - (A.x + A.w)).toBeCloseTo(B.x - GAP_LANES.AB, 9);
    expect(GAP_LANES.BC - (B.x + B.w)).toBeCloseTo(C.x - GAP_LANES.BC, 9);
  });

  it('keeps the two outer lanes 8u outside the outer roofs, as they always stood', () => {
    expect(A.x - GAP_LANES.westOfA).toBe(8);
    expect(GAP_LANES.eastOfC - (C.x + C.w)).toBe(8);
  });

  it('puts the lane between A and B on the exit gate\'s line: one junction where the lane runs north and the exit south', () => {
    expect(GAP_LANES.AB).toBe(EGRESS.x);
    const g = buildDepotLanes();
    // the lane starts at the exit's own junction; no second junction stands beside it
    expect(g.nodes.has('Sg1')).toBe(false);
    expect(g.nodes.get('S_eg')).toMatchObject({ x: EGRESS.x });
    expect(g.lanes.has('S_eg>Ng1')).toBe(true);
    expect(g.lanes.has('S_eg>egress')).toBe(true);
    // every other junction on the south collector stands at least 14.5u from the next: the two nearest are the west
    // lane's own junction and the ring's south-west corner (SW 30, Sg0 44.5), whose movements share no stream
    const south = [...g.nodes.values()].filter((n) => Math.abs(n.y - g.nodes.get('SW')!.y) < 1e-9).map((n) => n.x).sort((p, q) => p - q);
    const steps = south.slice(1).map((x, i) => x - south[i]);
    expect(Math.min(...steps)).toBeCloseTo(14.5, 9);
    expect(steps.filter((d) => d < 20)).toHaveLength(1);
  });

  it('sends every charging stall into the lane on its own side of its canopy\'s spine', () => {
    // 10 fast + 30 standard as built, 20 + 15 in the 20-post build-out, 30 fast in the 30-post build (chargerBuild.ts)
    for (const [build, count] of [['as_built', 40], ['dcfc20', 35], ['dcfc30', 30]] as const) {
      setChargerBuild(build);
      const stalls = generateStallsV2().filter((s) => s.type === 'dcfc' || s.type === 'l2');
      expect(stalls.length).toBe(count);
      for (const s of stalls) {
        const i = CANOPIES.findIndex((c) => s.position.x >= c.x && s.position.x <= c.x + c.w);
        expect(i, `${build} ${s.id} under a canopy`).toBeGreaterThanOrEqual(0);
        const c = CANOPIES[i];
        expect(gapLaneX(s.position.x), `${build} ${s.id}`).toBe(LANES[s.position.x < c.cx ? i : i + 1]);
      }
    }
  });

  it('keeps the canopies\' end-cap light poles on their spines', () => {
    for (const c of CANOPIES) expect(LIGHT_POLES.some((p) => p.x === c.cx && p.y > c.y + c.h)).toBe(true);
    expect(LIGHT_POLES).toHaveLength(11); // buildLayoutSeed names them LIGHT-01..11 by index
  });

  it('stands each end-cap pole outside its hall and off the south collector\'s paint', () => {
    // At y 165.3 they stood inside the halls (2026-12-04): each footing in its hall's south wall (y 165.6..166.0) and
    // the 18u pole under the roof the hall carries to y 166.
    const paint = SOUTH_LANE_Y - COLLECTOR_PAINT.canopySide;
    for (const c of CANOPIES) {
      const p = LIGHT_POLES.find((q) => q.x === c.cx && q.y > c.y + c.h)!;
      expect(p.y - LIGHT_POLE_FOOTING_R, `canopy ${c.id}'s end-cap footing south of its hall`).toBeGreaterThan(hallRect(c).y1 + 0.5);
      expect(p.y + LIGHT_POLE_FOOTING_R, `canopy ${c.id}'s end-cap footing north of the collector's paint`).toBeLessThan(paint - 1);
    }
  });
});
