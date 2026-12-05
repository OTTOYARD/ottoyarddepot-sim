import { describe, expect, it } from 'vitest';
import { ARM, FOREARM, TRACK, WALL, TOOLS, TURN_STAND, cellZ, HANG } from './tireCellSpec';
import { HEAD } from './tireSpec';
import { TIRE_BAY } from './tireBayFit';
import { armFK, armIK, apply, matMul, rotX, rotY, rotZ } from './tireArm';
import { TIRE_JOBS } from './tireProgram';
import {
  SIDES, TIRE_VEHICLES, armJoints, cellAngles, cellCheckState, cellCycle, cellGripState, cellHome, cellWallState, trackFor,
} from './tireCellProgram';

describe('the arm\'s kinematics', () => {
  it('finds the joints that FK gives the same flange for, over the working range', () => {
    let n = 0;
    for (const q1 of [-2.5, -0.7, 0, 0.9, 2.2]) for (const q2 of [-0.6, 0, 0.5, 1.1]) for (const q3 of [-0.9, 0, 0.8, 1.6])
      for (const q4 of [-0.4, 0.3]) for (const q5 of [0.4, 1.2, 1.9]) for (const q6 of [-2.0, 0.1, 1.7]) {
        const q = [q1, q2, q3, q4, q5, q6];
        const f = armFK(ARM, q);
        const back = armIK(ARM, f.p, f.R);
        // the elbow-up branch only: skip a pose FK made with the elbow down
        if (!back || Math.abs(back[1] - q2) > 1e-6) continue;
        n++;
        back.forEach((v, i) => expect(v).toBeCloseTo(q[i], 6));
      }
    expect(n).toBeGreaterThan(300);
  });
  it('stands straight up at zero, the forearm level', () => {
    const f = armFK(ARM, [0, 0, 0, 0, 0, 0]);
    expect(f.p[0]).toBeCloseTo(ARM.a1 + ARM.d4 + ARM.d6, 9);
    expect(f.p[1]).toBeCloseTo(ARM.d1 + ARM.a2 + ARM.a3, 9);
    expect(FOREARM).toBeCloseTo(Math.hypot(ARM.a3, ARM.d4), 4);
    expect(apply(matMul(rotY(0), rotZ(0), rotX(0)), [1, 2, 3])).toEqual([1, 2, 3]);
  });
});

describe('the cell in its bay', () => {
  it('keeps the wall inside the partition and a walkway between the track and the wall', () => {
    expect(WALL.frameX1).toBeLessThanOrEqual(TIRE_BAY.halfWidth - 0.01);
    expect(WALL.faceX + WALL.tyreWMax).toBeLessThanOrEqual(WALL.frameX0);
    // the pit is covered flush, so a person walks over it: the walkway is from the carriage's deck to the wheels' faces
    expect(WALL.faceX - (TRACK.x + TRACK.carriageHalfW)).toBeGreaterThan(0.60);
    expect(TRACK.x + TRACK.pitHalfW).toBeLessThan(WALL.faceX - 0.5);
    expect(Math.abs(cellZ(0))).toBeLessThan(TRACK.pitTo);
    expect(TRACK.pitTo).toBeLessThan(TIRE_BAY.north - 1.5);
  });
  it('keeps the upper tier over the largest wheel in the floor tier', () => {
    expect(WALL.tierBottom[1] - 0.08 - (WALL.tierBottom[0] + 2 * WALL.tyreRMax)).toBeGreaterThanOrEqual(0.05);
  });
  it('keeps stage 2\'s recess between every fleet car\'s tyres and north of every car', () => {
    for (const v of TIRE_VEHICLES) {
      expect(v.faceX - v.tyreW).toBeGreaterThan(TURN_STAND.r + 0.05);
    }
    expect(TURN_STAND.z + TURN_STAND.r).toBeLessThan(TOOLS.z + 1);
  });
  it('hangs the head as the hanger is built', () => {
    expect(HANG.up).toBeCloseTo(0.185 + HANG.hangerH + HANG.sensorT, 9);
    expect(HANG.back).toBe(-HEAD.tiltX);
  });
});

describe.each(TIRE_VEHICLES.map((v) => [v.key, v] as const))('%s: the program', (_k, v) => {
  for (const job of TIRE_JOBS) {
    it(`${job}: every moment is in reach, inside each joint's limits, and the arm never jumps`, () => {
      const cyc = cellCycle(v, job);
      const span = ARM.limits.map(() => [Infinity, -Infinity]);
      for (const side of SIDES) {
        let last: number[] | null = null;
        for (let i = 0; i < cyc.steps.length; i++) {
          for (let k = 1; k <= 8; k++) {
            const s = cyc.stateAt(i, k / 8);
            const q = armJoints(side, s[side]);
            q.forEach((val, j) => {
              expect(val, `${cyc.steps[i].id} J${j + 1}`).toBeGreaterThanOrEqual(ARM.limits[j][0]);
              expect(val, `${cyc.steps[i].id} J${j + 1}`).toBeLessThanOrEqual(ARM.limits[j][1]);
              span[j][0] = Math.min(span[j][0], val); span[j][1] = Math.max(span[j][1], val);
              if (last) expect(Math.abs(val - last[j]), `${cyc.steps[i].id} J${j + 1} jumps`).toBeLessThan(0.7);
            });
            expect(s[side].track).toBeGreaterThanOrEqual(TRACK.travelFrom);
            expect(s[side].track).toBeLessThanOrEqual(TRACK.travelTo);
            last = q;
          }
        }
      }
      if (process.env.CELL_SPAN) console.log(v.key, job, cyc.steps.length, cyc.total, span.map((s) => s.map((x) => +(x * 57.2958).toFixed(0))).join(' | '));
    });
  }
  it('ends where it starts', () => {
    const cyc = cellCycle(v);
    // at home again, the spindles left on this car's pitch circle
    const h = cellHome();
    const home = { ...h, W: { ...h.W, pcd: v.facts.pcd }, E: { ...h.E, pcd: v.facts.pcd } };
    expect(cellAngles(cyc.steps[cyc.steps.length - 1].end)).toEqual(cellAngles(home));
  });
  it('reaches every cell of the wall, both tiers, and the car\'s wheels', () => {
    for (const tier of [0, 1] as const) for (let c = 0; c < WALL.cols; c++) expect(() => cellAngles(cellWallState(v, tier, c))).not.toThrow();
    expect(() => cellAngles(cellGripState(v, 'front'))).not.toThrow();
    expect(() => cellAngles(cellGripState(v, 'rear'))).not.toThrow();
  });
});

it('reaches the torque check ring, and stands each carriage south of its work', () => {
  expect(() => cellAngles(cellCheckState())).not.toThrow();
  expect(trackFor(0)).toBe(-TRACK.off);
});
