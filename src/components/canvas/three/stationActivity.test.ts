import { describe, expect, it } from 'vitest';
import { generateStallsV2, ARRIVAL_ARCH, EXIT_ARCH, SOUTH_LANE_Y } from '@/lib/sitePlan';
import { activeSubjects, SpeedSampler, MOVING_U_S, type ActivityCar, type LivePose, type RobotStation } from './stationActivity';
import type { RobotState } from './stationShots';

const stalls = generateStallsV2(10, 30);
const stall = (id: string) => stalls.find((s) => s.id === id)!;
const NORTH = -Math.PI / 2, SOUTH = Math.PI / 2;

/** A depot with these cars, at these poses and speeds, and (when given) its machines doing these things. */
function depot(
  cars: (ActivityCar & { pose: LivePose; speed?: number })[],
  robots?: Partial<Record<`${RobotStation} ${string}`, RobotState>>,
  ports?: Record<string, number>,
) {
  return activeSubjects({
    vehicles: cars,
    stalls,
    pose: (id) => cars.find((c) => c.id === id)?.pose,
    speed: (id) => cars.find((c) => c.id === id)?.speed ?? 0,
    robot: robots ? (k, id) => robots[`${k} ${id}`] : undefined,
    portAlong: ports ? (id) => ports[id] : undefined,
  });
}
const at = (id: string, d = 0) => ({ x: stall(id).position.x + d, y: stall(id).position.y, heading: 0 });

describe('which stations are working', () => {
  it('a car charging on a fast charger: its charge arm and clean arm, and the hall it is in', () => {
    const a = depot([{ id: 'c1', status: 'charging', assignedStall: 'DCFC-03', pose: at('DCFC-03') }]);
    expect(a.chargeArm.map((s) => s.stallId)).toEqual(['DCFC-03']);
    expect(a.cleanArm.map((s) => s.stallId)).toEqual(['DCFC-03']);
    expect(a.dcfcHall).toHaveLength(1);
    // the subject is the STALL's pose, so the recipe is in the stall's frame
    expect(a.chargeArm[0]).toMatchObject({ x: stall('DCFC-03').position.x, y: stall('DCFC-03').position.y, carId: 'c1' });
  });

  it('not yet parked (2u off its stall), or parked but not charging: no arm at work', () => {
    expect(depot([{ id: 'c1', status: 'charging', assignedStall: 'DCFC-03', pose: at('DCFC-03', 2) }]).chargeArm).toEqual([]);
    expect(depot([{ id: 'c1', status: 'departing', assignedStall: 'DCFC-03', pose: at('DCFC-03') }]).chargeArm).toEqual([]);
  });

  it('a standard charger, a wash bay and a service bay, each with its car parked', () => {
    const a = depot([
      { id: 'l', status: 'charging', assignedStall: 'L2-04', pose: at('L2-04') },
      { id: 'w', status: 'washing', assignedStall: 'WASH-02', pose: at('WASH-02') },
      { id: 'd', status: 'detailing', assignedStall: 'WASH-01', pose: at('WASH-01') },
      { id: 's', status: 'maintenance', assignedStall: 'SVC-01', pose: at('SVC-01') },
    ]);
    expect(a.l2.map((s) => s.stallId)).toEqual(['L2-04']);
    expect(a.wash.map((s) => s.stallId).sort()).toEqual(['WASH-01', 'WASH-02']);
    expect(a.service.map((s) => s.stallId)).toEqual(['SVC-01']);
    expect(a.chargeArm).toEqual([]);
  });

  it('a car driving north through the arrival arch, and not one parked there or driving the other way', () => {
    const p = { x: ARRIVAL_ARCH.cx, y: ARRIVAL_ARCH.cy + 4 };
    expect(depot([{ id: 'c', status: 'approaching', assignedStall: null, pose: { ...p, heading: NORTH }, speed: 3 }]).arrival).toHaveLength(1);
    expect(depot([{ id: 'c', status: 'approaching', assignedStall: null, pose: { ...p, heading: NORTH }, speed: 0 }]).arrival).toEqual([]);
    expect(depot([{ id: 'c', status: 'departing', assignedStall: null, pose: { ...p, heading: SOUTH }, speed: 3 }]).arrival).toEqual([]);
  });

  it('a car driving south through the exit arch', () => {
    const pose = { x: EXIT_ARCH.cx, y: EXIT_ARCH.cy - 3, heading: SOUTH };
    expect(depot([{ id: 'c', status: 'departing', assignedStall: null, pose, speed: 3 }]).exit).toHaveLength(1);
  });

  it('a car pulling into its staging stall, and not one already parked in it', () => {
    const st = stall('STAGE-12').position;
    const moving = { x: st.x + 9, y: st.y, heading: Math.PI };
    expect(depot([{ id: 'c', status: 'staging', assignedStall: 'STAGE-12', pose: moving, speed: 2 }]).staging.map((s) => s.stallId)).toEqual(['STAGE-12']);
    expect(depot([{ id: 'c', status: 'staging', assignedStall: 'STAGE-12', pose: at('STAGE-12'), speed: 0 }]).staging).toEqual([]);
  });

  it('a moving car on open road is a chase subject; one under a canopy or in a bay is not', () => {
    const road = depot([{ id: 'c', status: 'approaching', assignedStall: null, pose: { x: 150, y: SOUTH_LANE_Y, heading: Math.PI }, speed: 4, label: 'twin-sim-007' }]);
    expect(road.car).toEqual([expect.objectContaining({ carId: 'c', label: 'twin-sim-007' })]);
    const canopy = depot([{ id: 'c', status: 'approaching', assignedStall: null, pose: { x: 67.5, y: 120, heading: NORTH }, speed: 4 }]);
    expect(canopy.car).toEqual([]);
    const slow = depot([{ id: 'c', status: 'queued', assignedStall: null, pose: { x: 150, y: SOUTH_LANE_Y, heading: 0 }, speed: MOVING_U_S / 2 }]);
    expect(slow.car).toEqual([]);
  });

  it('lists the subjects in a stable order (by car id), whatever order the roster is in', () => {
    const cars = ['DCFC-01', 'DCFC-02', 'DCFC-03'].map((s, i) => ({ id: `c${3 - i}`, status: 'charging', assignedStall: s, pose: at(s) }));
    const a = depot(cars), b = depot([...cars].reverse());
    expect(a.chargeArm.map((s) => s.carId)).toEqual(['c1', 'c2', 'c3']);
    expect(b.chargeArm).toEqual(a.chargeArm);
  });

  it('with the machines\' sessions: a station works only while its machine is off home, and a moving one comes first', () => {
    const cars = [
      { id: 'c1', status: 'charging', assignedStall: 'DCFC-01', pose: at('DCFC-01') },
      { id: 'c2', status: 'charging', assignedStall: 'DCFC-02', pose: at('DCFC-02') },
      { id: 'c3', status: 'charging', assignedStall: 'DCFC-03', pose: at('DCFC-03') },
      { id: 'w1', status: 'washing', assignedStall: 'WASH-01', pose: at('WASH-01') },
      { id: 's1', status: 'maintenance', assignedStall: 'SVC-01', pose: at('SVC-01') },
      { id: 's2', status: 'maintenance', assignedStall: 'SVC-02', pose: at('SVC-02') },
    ];
    const a = depot(cars, {
      'chargeArm DCFC-01': 'holding', 'chargeArm DCFC-02': 'idle', 'chargeArm DCFC-03': 'moving',
      'cleanArm DCFC-01': 'idle', 'cleanArm DCFC-02': 'moving', 'cleanArm DCFC-03': 'idle',
      'wash WASH-01': 'idle',
      // a technician's seat leaves the tire machine at home; a tire job's moves it
      'service SVC-01': 'idle', 'service SVC-02': 'moving',
    }, { c1: -4.5, c3: 2.5 });
    // the arm that moves first, then the one plugged in; the stowed one is not at work
    expect(a.chargeArm.map((s) => [s.stallId, s.robot, s.portAlong])).toEqual([['DCFC-03', 'moving', 2.5], ['DCFC-01', 'holding', -4.5]]);
    expect(a.cleanArm.map((s) => s.stallId)).toEqual(['DCFC-02']);
    expect(a.wash).toEqual([]);
    expect(a.service.map((s) => s.stallId)).toEqual(['SVC-02']);
  });

  it('an arm that moves home after the charge is at work, whatever the car\'s status says', () => {
    const car = { id: 'c1', status: 'departing', assignedStall: 'DCFC-03', pose: at('DCFC-03') };
    expect(depot([car], { 'chargeArm DCFC-03': 'moving' }).chargeArm.map((s) => s.stallId)).toEqual(['DCFC-03']);
    expect(depot([car], { 'chargeArm DCFC-03': 'idle' }).chargeArm).toEqual([]);
  });

  it('a machine with no session answers as before: by the car\'s status', () => {
    const a = depot([{ id: 'c1', status: 'charging', assignedStall: 'DCFC-03', pose: at('DCFC-03') }], {});
    expect(a.chargeArm.map((s) => s.stallId)).toEqual(['DCFC-03']);
    expect(a.chargeArm[0].robot).toBeUndefined();
  });

  it('an empty depot is idle at every station', () => {
    const a = depot([]);
    for (const subs of Object.values(a)) expect(subs).toEqual([]);
  });
});

describe('the speed sampler', () => {
  it('measures plan units a second over its interval, and forgets a car that leaves', () => {
    const s = new SpeedSampler(250);
    const poses = new Map<string, LivePose>([['a', { x: 0, y: 0, heading: 0 }]]);
    const cars = [{ id: 'a' }];
    s.sample(1000, cars, (id) => poses.get(id));
    poses.set('a', { x: 3, y: 4, heading: 0 });
    s.sample(1100, cars, (id) => poses.get(id)); // too soon: ignored
    expect(s.speed('a')).toBe(0);
    s.sample(1500, cars, (id) => poses.get(id));
    expect(s.speed('a')).toBeCloseTo(10, 9); // 5u in 0.5 s
    s.sample(2000, [], (id) => poses.get(id));
    expect(s.speed('a')).toBe(0);
  });
});
