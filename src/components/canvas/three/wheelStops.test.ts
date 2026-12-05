import { describe, it, expect, afterEach } from 'vitest';
import {
  generateStallsV2, chargerStallFrame, chargerStallPaint, PARK_RUNS, STAGING_STALL_PAINT,
  WEST_AISLE_X, EAST_AISLE_X, TEMP_LANE_X, SOUTH_LANE_Y, N1_LANE_Y,
} from '@/lib/sitePlan';
import { CHARGER_BUILDS, setChargerBuild, type ChargerBuild } from '@/lib/chargerBuild';
import { allStructureSolids, boxGap, parkedBox, type OBox } from '@/lib/structurePlan';
import { FLEET_SPECS } from '@/lib/fleetModels/fleet';
import { METRES_PER_PLAN_UNIT } from '@/lib/ottoChargeArm/cobotSpec';
import { parkedHeading } from '@/engine/TwinMotionDriver';
import {
  FRONT_TYRES, hasWheelStop, tyreContactReach, wheelStopPose,
  WHEEL_STOP_NEAR, WHEEL_STOP_SETBACK, WHEEL_STOP_SIZE, WHEEL_STOP_TOP, WHEEL_STOP_TYRE_GAP,
} from './wheelStops';

/**
 * A wheel stop is a bumper the tyre rolls up against, so it must lie ACROSS the
 * stall, square to the car. Every staging stop was drawn turned 90 degrees, lying
 * along the car and parallel to the stall lines, and nothing checked it: the founder
 * caught it on screen (2026-10-04). These tests pin it for every stall the site
 * declares, using the same orientation algebra the renderer uses.
 */

// toWorld maps plan to world as worldX = 150 - x, worldZ = 110 - y, so a plan
// direction (dx, dy) is the world direction (-dx, -dy) in (X, Z).
const worldDir = (d: { x: number; y: number }) => ({ x: -d.x, z: -d.y });
// Ry(r) sends the box's local +X, its long axis, to world (cos r, 0, -sin r).
const longAxis = (rotY: number) => ({ x: Math.cos(rotY), z: -Math.sin(rotY) });
// ...and its local +Z, its depth, to world (sin r, 0, cos r).
const depthAxis = (rotY: number) => ({ x: Math.sin(rotY), z: Math.cos(rotY) });
const dot = (a: { x: number; z: number }, b: { x: number; z: number }) => a.x * b.x + a.z * b.z;

const stalls = generateStallsV2();
const parked = stalls.filter(hasWheelStop);
const staging = parked.filter((s) => s.type === 'staging');
const chargers = parked.filter((s) => s.type === 'l2' || s.type === 'dcfc');

describe('wheel stops', () => {
  it('every parking stall gets one, and no pull-through bay does', () => {
    expect(staging).toHaveLength(113);
    expect(chargers.filter((s) => s.type === 'l2')).toHaveLength(30);
    expect(chargers.filter((s) => s.type === 'dcfc')).toHaveLength(10);
    expect(stalls.filter((s) => s.type === 'wash' || s.type === 'service').some(hasWheelStop)).toBe(false);
  });

  it('every stop lies across its stall: its long axis is square to the car', () => {
    for (const s of parked) {
      const car = worldDir(chargerStallFrame(s.position.angle).fwd);
      const across = longAxis(wheelStopPose(s).rotY);
      expect(Math.abs(dot(car, across)), s.id).toBeLessThan(1e-9);
    }
  });

  it("every stop sits on its car's own axis, WHEEL_STOP_SETBACK from the centre, not beside the car", () => {
    for (const s of parked) {
      const p = wheelStopPose(s);
      const off = { x: p.x - s.position.x, y: p.y - s.position.y };
      const { fwd } = chargerStallFrame(s.position.angle);
      expect(Math.abs(off.x * fwd.y - off.y * fwd.x), s.id).toBeLessThan(1e-9);
      expect(Math.hypot(off.x, off.y), s.id).toBeCloseTo(WHEEL_STOP_SETBACK, 9);
    }
  });

  it('staging stops sit at the stall head, the end away from the aisle the car comes off', () => {
    const aisle: Record<string, { axis: 'x' | 'y'; at: number }> = {
      W: { axis: 'x', at: WEST_AISLE_X },
      E: { axis: 'x', at: EAST_AISLE_X },
      TW: { axis: 'x', at: TEMP_LANE_X },
      TE: { axis: 'x', at: TEMP_LANE_X },
      S1: { axis: 'y', at: SOUTH_LANE_Y },
      S2: { axis: 'y', at: SOUTH_LANE_Y },
      S3: { axis: 'y', at: SOUTH_LANE_Y },
      N1: { axis: 'y', at: N1_LANE_Y },
    };
    for (const run of PARK_RUNS) {
      const a = aisle[run.id];
      expect(a, `no aisle declared for run ${run.id}`).toBeDefined();
      for (let i = 0; i < run.n; i++) {
        const c = { x: run.x0 + i * run.dx, y: run.y0 + i * run.dy };
        const p = wheelStopPose({ type: 'staging', position: { ...c, angle: run.angle } });
        expect(Math.abs(p[a.axis] - a.at), `${run.id} #${i}`).toBeGreaterThan(Math.abs(c[a.axis] - a.at));
      }
    }
  });

  it('neighbouring stops in a run never touch: each fits inside its stall pitch', () => {
    for (const run of PARK_RUNS) {
      const pitch = Math.hypot(run.dx, run.dy);
      const along = worldDir({ x: run.dx / pitch, y: run.dy / pitch });
      const { rotY } = wheelStopPose({ type: 'staging', position: { x: run.x0, y: run.y0, angle: run.angle } });
      const extent = Math.abs(dot(longAxis(rotY), along)) * WHEEL_STOP_SIZE.length
        + Math.abs(dot(depthAxis(rotY), along)) * WHEEL_STOP_SIZE.depth;
      // The stop now spans the stall's width, so the run's pitch has to clear it.
      expect(extent, run.id).toBeCloseTo(WHEEL_STOP_SIZE.length, 9);
      expect(pitch - extent, run.id).toBeGreaterThan(0.5);
    }
  });

  it("a staging stop is at the car's nose as the motion driver parks it, not under its tail", () => {
    for (const s of staging) {
      const h = parkedHeading('staging', s.position.angle, s.position.x, s.position.y);
      const p = wheelStopPose(s);
      const along = (p.x - s.position.x) * Math.cos(h) + (p.y - s.position.y) * Math.sin(h);
      expect(along, s.id).toBeCloseTo(WHEEL_STOP_SETBACK, 9);
    }
  });
});

/**
 * WHERE ALONG THE CAR. Chase, 2026-12-03: "The front tires of all vehicles used to pass through them, instead of
 * stopping against or just before them." Every stop stood 3.4u from the car's centre, its depth 3.05..3.75u, under the
 * front axle of every car. A tyre is a circle standing on the deck; the stop is a box whose near face stands
 * WHEEL_STOP_NEAR ahead of the car's centre and whose top edge stands WHEEL_STOP_TOP above the deck. The tyre rests
 * against the stop when the circle meets that top edge, and passes through it when the circle reaches past it.
 */
describe('wheel stops and the tyres that roll up to them', () => {
  const M = METRES_PER_PLAN_UNIT;
  // The tyre's centre is (axle, radius) in (along the car, above the deck). Its nearest point of the stop is the stop's
  // top front edge (near, top): the axle is behind the near face and the tyre's centre is above the stop's top.
  const clearance = (t: (typeof FRONT_TYRES)[number]) =>
    Math.hypot(WHEEL_STOP_NEAR - t.axle, t.radius - WHEEL_STOP_TOP) - t.radius;

  it('every car the yard draws is measured: the generic car and all six fleet models', () => {
    expect(FRONT_TYRES.map((t) => t.key)).toEqual(['generic', ...FLEET_SPECS.map((v) => v.key)]);
    expect(FRONT_TYRES).toHaveLength(7);
    for (const t of FRONT_TYRES) {
      expect(t.axle, t.key).toBeGreaterThan(t.radius);
      expect(WHEEL_STOP_TOP, t.key).toBeLessThan(t.radius); // the stop is lower than every axle
    }
  });

  it("no car's front tyre reaches into its stop", () => {
    for (const t of FRONT_TYRES) {
      expect(tyreContactReach(t), t.key).toBeLessThan(WHEEL_STOP_NEAR);
      expect(clearance(t), t.key).toBeGreaterThan(0);
    }
    // the old stop: 3.4u to its centre, so its near face stood at 3.05u, behind every front tyre's contact point
    const oldNear = 3.4 - WHEEL_STOP_SIZE.depth / 2;
    expect(FRONT_TYRES.filter((t) => tyreContactReach(t) > oldNear)).toHaveLength(7);
  });

  it("every car's front tyre stops against its stop or just before it", () => {
    const gaps = FRONT_TYRES.map((t) => ({ key: t.key, m: (WHEEL_STOP_NEAR - tyreContactReach(t)) * M }));
    console.log(`WHEEL STOP gaps, tyre to stop at its top edge: ${gaps.map((g) => `${g.key} ${(g.m * 100).toFixed(1)} cm`).join(', ')}`);
    // The farthest-reaching tyre (the Lucid Gravity) stands WHEEL_STOP_TYRE_GAP short: against it.
    expect(Math.min(...gaps.map((g) => g.m))).toBeCloseTo(WHEEL_STOP_TYRE_GAP * M, 9);
    // A shorter car parks at the same centre, so it stops further short: the shortest reach (the Zoox) 23.7 cm.
    for (const g of gaps) expect(g.m, g.key).toBeLessThan(0.25);
  });

  it('every stop stays inside its painted stall, behind the line at its head', () => {
    const far = WHEEL_STOP_NEAR + WHEEL_STOP_SIZE.depth;
    expect(far).toBeLessThan(STAGING_STALL_PAINT.along / 2 - 0.4);
    expect(far).toBeLessThan(chargerStallPaint('dcfc').len / 2 - 1);
    expect(far).toBeLessThan(chargerStallPaint('l2').len / 2 - 1);
  });

  afterEach(() => { setChargerBuild('as_built'); });

  it('no stop touches a built solid or another parked car, in every charger build', () => {
    for (const build of Object.keys(CHARGER_BUILDS) as ChargerBuild[]) {
      setChargerBuild(build);
      const all = generateStallsV2();
      const solids = allStructureSolids();
      const cars = all.filter(hasWheelStop);
      for (const s of cars) {
        const p = wheelStopPose(s);
        // the box's long axis lies across the car: plan heading of the car + 90 degrees
        const h = Math.atan2(p.y - s.position.y, p.x - s.position.x);
        const box: OBox = { cx: p.x, cy: p.y, hl: WHEEL_STOP_SIZE.length / 2, hw: WHEEL_STOP_SIZE.depth / 2, th: h + Math.PI / 2 };
        for (const k of solids) {
          // 0.15u (7 cm) is the tightest today: a W-run stop's end beside its carport's column, unchanged by the move
          expect(boxGap(box, k.box), `${build} ${s.id} vs ${k.kind}`).toBeGreaterThan(0.1);
        }
        for (const o of cars) {
          if (o.id !== s.id) expect(boxGap(box, parkedBox(o.position)), `${build} ${s.id} vs ${o.id}`).toBeGreaterThan(1);
        }
      }
    }
  });
});
