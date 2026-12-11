/**
 * Depot integration for the OTTO-CHARGE ARM.
 *
 * verifyIK proves the solver; verifyGeometry proves the mesh matches it. This
 * proves the third thing, which is the one that actually bit the previous arm:
 * that the arm is placed correctly IN THIS DEPOT, against this site plan, for
 * every stall it is fitted to.
 */

import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { generateStallsV2, CANOPIES } from '@/lib/sitePlan';
import { placeArm, portInArmFrame, portInVehicleFrame, PEDESTAL_OFFSET_PU } from './depotPlacement';
import { portFor } from './chargePort';
import { solveIK, forwardTCP } from './cobotIK';
import { OTTO_CHARGE_ARM, PLAN_UNITS_PER_METRE, METRES_PER_PLAN_UNIT, MOUNT_HEIGHT_M, FLANK_STANDOFF_M } from './cobotSpec';
import { phaseAt, chargeProgress, ROBOTIC_OVERHEAD_SECONDS, stallHasArm } from './roboticService';
import { vehicleMayMove, isTethered, NOMINAL_SEQUENCE } from './armStateMachine';
import { poseFor } from './armMotion';
import { CAR_WIDTH } from '@/engine/motion/traffic';
import { DECK_Y, yawFromHeading2D } from '@/components/canvas/three/coordUtils';
import { parkedHeading } from '@/engine/TwinMotionDriver';
import { FLEET_SPECS } from '@/lib/fleetModels/fleet';
import { inletYawInYard, sideInletOnBody } from '@/lib/fleetModels/ports';
import type { FleetModelKey } from '@/lib/fleetModels/assign';
import { armMateFor, fallbackArmTarget, fallbackInletHalfM, twinInletHalfM, type TwinPort } from './vehiclePort';

const spec = OTTO_CHARGE_ARM;
const CAR_HALF_WIDTH_M = (CAR_WIDTH * METRES_PER_PLAN_UNIT) / 2;
// Every fast charger the depot can have: the 30-post build's 30 (otto-q-core 0759 and 0763; its DCFC-01..10 stand
// where canopy A's do as built), so the arms on canopies B and C are placed, reach and mate as canopy A's do.
const dcfc = () => generateStallsV2(30, 0, 3, 113, 2).filter((s) => s.type === 'dcfc');

describe('arm placement in the depot', () => {
  it('fits exactly the 10 DCFC stalls and no L2 stall', () => {
    const stalls = generateStallsV2();
    expect(stalls.filter((s) => stallHasArm(s.type))).toHaveLength(10);
    expect(stalls.filter((s) => s.type === 'l2').every((s) => !stallHasArm(s.type))).toBe(true);
  });

  it('fits all 30 posts of the 30-post build, ten under each canopy', () => {
    const fitted = generateStallsV2(30, 0, 3, 113, 2).filter((s) => stallHasArm(s.type));
    expect(fitted).toHaveLength(30);
    const under = (x: number) => CANOPIES.reduce((b, c) => (Math.abs(c.cx - x) < Math.abs(b.cx - x) ? c : b)).id;
    const per = fitted.reduce<Record<string, number>>((m, s) => ((m[under(s.position.x)] = (m[under(s.position.x)] ?? 0) + 1), m), {});
    expect(per).toEqual({ A: 10, B: 10, C: 10 });
  });

  it('anchors on the PEDESTAL, not on the parking space', () => {
    // The previous arm used stall.position — the car's spot. The pedestal stands
    // PEDESTAL_OFFSET_PU off the parked car's flank. They must differ by exactly
    // that, or the arms are growing out of the tarmac again. Measured in the car's
    // own frame, at the heading the driver actually parks it at (angled 60° to the
    // lane since 2026-09-28: the pedestal is square to the car on its south-side
    // flank, whatever the bearing).
    for (const s of dcfc()) {
      const p = placeArm(s.id, s.position.x, s.position.y, s.position.angle);
      const h = parkedHeading('dcfc', s.position.angle, s.position.x, s.position.y);
      const dx = -(p.world[0] - p.carWorld[0]); // plan x runs against world X
      const dy = -(p.world[2] - p.carWorld[2]); // plan y runs against world Z
      expect(Math.abs(-dx * Math.sin(h) + dy * Math.cos(h))).toBeCloseTo(PEDESTAL_OFFSET_PU, 6);
      // abeam: the pedestal is beside the car, never fore or aft of it
      expect(dx * Math.cos(h) + dy * Math.sin(h)).toBeCloseTo(0, 6);
    }
  });

  it('stands on the left of every car, on both columns of every canopy, and faces the car', () => {
    const stalls = dcfc();
    // Every charger is on its car's left since 2026-11-13 (depotPlacement.towardFor): no vehicle in the fleet has
    // its charge inlet on the right.
    const lateral = new Set<number>();
    for (const c of CANOPIES) {
      const mine = stalls.filter((s) => Math.abs(s.position.x - c.cx) < c.w / 2);
      expect(mine, c.id).toHaveLength(10);
      // both columns of the canopy are there: cars facing east and cars facing west
      expect(new Set(mine.map((s) => Math.sign(c.cx - s.position.x))), c.id).toEqual(new Set([1, -1]));
      for (const s of mine) {
        const p = placeArm(s.id, s.position.x, s.position.y, s.position.angle);
        expect(p.toward, s.id).toBe(-1);
        const h = parkedHeading('dcfc', s.position.angle, s.position.x, s.position.y);
        const dx = -(p.world[0] - p.carWorld[0]);
        const dy = -(p.world[2] - p.carWorld[2]);
        // which side of the car's own axis the pedestal is on: one sign for every stall
        lateral.add(Math.sign(-dx * Math.sin(h) + dy * Math.cos(h)));
      }
    }
    expect(lateral.size).toBe(1);

    for (const s of stalls) {
      const p = placeArm(s.id, s.position.x, s.position.y, s.position.angle);
      // local +Z under Ry(theta) maps to (sin theta, 0, cos theta); it must
      // point from the pedestal toward the car.
      const fx = Math.sin(p.rotationY);
      const fz = Math.cos(p.rotationY);
      const dx = p.carWorld[0] - p.world[0];
      const dz = p.carWorld[2] - p.world[2];
      const len = Math.hypot(dx, dz);
      expect(fx * (dx / len) + fz * (dz / len)).toBeCloseTo(1, 6);
    }
  });

  it('scales metres into plan units (the toy-car bug)', () => {
    const p = placeArm('DCFC-01', CANOPIES[0].cx - 7, 88, 60);
    expect(p.scale).toBeCloseTo(1 / 0.4785, 6);
    expect(p.scale).toBeGreaterThan(2);
    // mount height must be expressed in plan units too, and measured from the
    // asphalt DECK — the grade the vehicles' tyres rest on — not from y=0.
    expect(p.world[1]).toBeCloseTo(DECK_Y + MOUNT_HEIGHT_M * PLAN_UNITS_PER_METRE, 6);
  });
});

describe('the arm actually reaches every vehicle it is asked to serve', () => {
  it('solves exactly onto the port, entering along the port axis', () => {
    const oems = ['tesla', 'waymo', 'zoox', 'cruise', 'motional', 'van', null, 'unknown-oem'];
    let checked = 0;
    for (const s of dcfc()) {
      const { toward } = placeArm(s.id, s.position.x, s.position.y, s.position.angle);
      for (let i = 0; i < 12; i++) {
        for (const oem of oems) {
          const port = portFor(`veh-${s.id}-${i}`, oem);
          const target = portInArmFrame(port.along, port.height, CAR_HALF_WIDTH_M, toward);
          const sol = solveIK(target, { x: 0, y: 0, z: -1 }, spec);
          expect(sol.reachable, `${s.id} ${oem} along=${port.along} h=${port.height}`).toBe(true);
          const tip = forwardTCP(sol, spec);
          expect(Math.hypot(tip.x - target.x, tip.y - target.y, tip.z - target.z)).toBeLessThan(1e-9);
          checked++;
        }
      }
    }
    expect(checked).toBe(30 * 12 * oems.length);
  });

  /**
   * THE ONE THAT MATTERS ON CAMERA: the charge-port ring Vehicle3D draws on the
   * flank and the point ChargingArm solves its IK to must be the SAME WORLD
   * POINT. They are reached by completely different routes — one through the
   * vehicle's own frame in plan units, the other through the arm group's
   * rotate-and-scale in metres — so nothing but an assertion keeps them equal.
   *
   * This is what caught two real defects: the arm mounting off y=0 while the
   * cars rest on the 0.26 asphalt deck, and portInArmFrame passing `along`
   * through unsigned so half the stalls mated to the wrong end of the car.
   */
  it('mates the arm to the port you can actually SEE', () => {
    const CAR_HALF_W_PU = CAR_WIDTH / 2;
    const oems = ['tesla', 'waymo', 'zoox', 'cruise', 'motional', 'van', null];
    let checked = 0;

    for (const s of dcfc()) {
      const p = placeArm(s.id, s.position.x, s.position.y, s.position.angle);

      // How ChargingArm places the arm: group at world, Ry(rotationY), scaled.
      const armGroup = new THREE.Object3D();
      armGroup.position.set(...p.world);
      armGroup.rotation.y = p.rotationY;
      armGroup.scale.setScalar(p.scale);
      armGroup.updateMatrixWorld(true);

      // How Vehicle3D places the vehicle: at the stall, yawed to the heading the
      // driver parks it at (parkedHeading: its stall's 60° bearing, toward the spine).
      const carGroup = new THREE.Object3D();
      carGroup.position.set(p.carWorld[0], 0, p.carWorld[2]);
      carGroup.rotation.y = yawFromHeading2D(parkedHeading('dcfc', s.position.angle, s.position.x, s.position.y));
      carGroup.updateMatrixWorld(true);

      for (const oem of oems) {
        const port = portFor(`veh-${s.id}-${oem}`, oem);

        const solved = armGroup.localToWorld(new THREE.Vector3().copy(
          portInArmFrame(port.along, port.height, CAR_HALF_WIDTH_M, p.toward) as THREE.Vector3Like,
        ));
        // Vehicle3D presents the port on the flank facing the pedestal.
        const side = -p.toward as 1 | -1;
        const drawn = carGroup.localToWorld(new THREE.Vector3().copy(
          portInVehicleFrame(port.along, port.height, CAR_HALF_W_PU, side) as THREE.Vector3Like,
        ));

        expect(solved.distanceTo(drawn), `${s.id} ${oem}`).toBeLessThan(1e-9);
        // and it really is on the pedestal's side of the car, not the far flank
        const toPort = { x: drawn.x - p.carWorld[0], z: drawn.z - p.carWorld[2] };
        const toPed = { x: p.world[0] - p.carWorld[0], z: p.world[2] - p.carWorld[2] };
        expect(toPort.x * toPed.x + toPort.z * toPed.z).toBeGreaterThan(0);
        checked++;
      }
    }
    expect(checked).toBe(30 * oems.length);
  });

  // 2026-12-11, Chase: *"Some of the charging ports are floating off cars."* The ring stood at half the car's widest
  // width, and a flank is narrower than that at a rear quarter (a Model Y's inlet is 12.5 cm inside it). Now the ring and
  // the plug both stand on the skin of the model the car is drawn as, with or without a port from the twin.
  it('mates the arm to the ring on a fleet model, and the ring is on that model\'s skin', () => {
    const PUM = PLAN_UNITS_PER_METRE;
    let checked = 0;
    for (const s of dcfc()) {
      const p = placeArm(s.id, s.position.x, s.position.y, s.position.angle);
      const armGroup = new THREE.Object3D();
      armGroup.position.set(...p.world);
      armGroup.rotation.y = p.rotationY;
      armGroup.scale.setScalar(p.scale);
      armGroup.updateMatrixWorld(true);
      const carGroup = new THREE.Object3D();
      carGroup.position.set(p.carWorld[0], 0, p.carWorld[2]);
      carGroup.rotation.y = yawFromHeading2D(parkedHeading('dcfc', s.position.angle, s.position.x, s.position.y));
      carGroup.updateMatrixWorld(true);

      for (const fs of FLEET_SPECS) {
        const key = fs.key as FleetModelKey;
        const cp = fs.chargePort;
        // 1. With the twin's port (its profile is the model): the plug's inlet, where the mate puts it, is the ring.
        if (cp && cp.face !== 'rear') {
          const tp: TwinPort = {
            profile: key, face: cp.face, along_m: fs.dims.length / 2 - cp.xr, height_m: cp.y, lateral_m: 0,
            connector: cp.connector, either_side: !!cp.presentsEitherSide, assumed: !!cp.assumed,
            length_m: fs.dims.length, width_m: fs.dims.width,
          };
          const { mate } = armMateFor(tp, p.toward, key);
          const half = twinInletHalfM(tp, key);
          const skin = sideInletOnBody(fs, cp.xr, cp.y, cp.face === 'left' ? -1 : 1);
          expect(Math.abs(half - Math.abs(skin.point[2])), `${s.id} ${key} skin`).toBeLessThan(1e-12);
          expect(half, `${key} inside its widest line`).toBeLessThanOrEqual(fs.dims.width / 2);
          if (mate.ok) {
            const solved = armGroup.localToWorld(new THREE.Vector3(mate.port.x, mate.port.y, mate.port.z));
            const flank = (cp.face === 'left' ? 1 : -1) as 1 | -1;
            const drawn = carGroup.localToWorld(new THREE.Vector3().copy(
              portInVehicleFrame(tp.along_m, tp.height_m, half * PUM, flank) as THREE.Vector3Like,
            ));
            expect(solved.distanceTo(drawn), `${s.id} ${key} plug vs ring`).toBeLessThan(1e-9);
            // the cross-slide carried the base in by the inlet's depth: the joints are solved at the measured standoff
            expect(mate.flankStandoffM, `${s.id} ${key} standoff`).toBeCloseTo(FLANK_STANDOFF_M, 9);
            // the socket faces out of its panel (Vehicle3D: Ry(yaw) turns the socket's +X)
            const yaw = inletYawInYard(fs, tp.along_m, tp.height_m, cp.face);
            const n = skin.normal;
            const h = Math.hypot(n[0], n[2]);
            expect(Math.cos(yaw) * (-n[2] / h) + -Math.sin(yaw) * (n[0] / h), `${key} socket yaw`).toBeGreaterThan(1 - 1e-12);
            checked++;
          }
        }
        // 2. With no port from the twin: the old inlet's fore/aft and height, on this model's skin.
        const id = `veh-${s.id}-${key}`;
        const port = portFor(id, null);
        const target = fallbackArmTarget(id, undefined, p.toward, key);
        const half = fallbackInletHalfM(port.along, port.height, key);
        const skin = sideInletOnBody(fs, fs.dims.length / 2 - port.along, port.height, 1);
        expect(Math.abs(half - Math.abs(skin.point[2])), `${s.id} ${key} fallback skin`).toBeLessThan(1e-12);
        const solved = armGroup.localToWorld(new THREE.Vector3().copy(target.port as THREE.Vector3Like));
        const drawn = carGroup.localToWorld(new THREE.Vector3().copy(
          portInVehicleFrame(port.along, port.height, half * PUM, -p.toward as 1 | -1) as THREE.Vector3Like,
        ));
        expect(solved.distanceTo(drawn), `${s.id} ${key} fallback`).toBeLessThan(1e-9);
        checked++;
      }
    }
    // 30 posts: five side inlets mated (no fleet inlet faces right) and six fallbacks each
    expect(checked).toBe(30 * (5 + 6));
  });

  it('gives the same vehicle the same port every time', () => {
    const a = portFor('veh-42', 'waymo');
    const b = portFor('veh-42', 'waymo');
    expect(a).toEqual(b);
    expect(portFor('veh-43', 'waymo')).not.toEqual(a);
  });
});

describe('the connection cycle', () => {
  const DURATION = 900 + ROBOTIC_OVERHEAD_SECONDS; // a 15-minute DCFC charge

  it('walks the nominal sequence in order, with no gaps', () => {
    const seen: string[] = [];
    for (let t = 0; t <= DURATION; t += 0.25) {
      const { phase } = phaseAt(t, DURATION);
      if (seen[seen.length - 1] !== phase) seen.push(phase);
    }
    expect(seen).toEqual(NOMINAL_SEQUENCE.filter((p) => p !== 'stowed'));
  });

  it('delivers current ONLY while the connector is latched', () => {
    for (let t = 0; t <= DURATION; t += 0.5) {
      const { phase } = phaseAt(t, DURATION);
      const p = chargeProgress(t, DURATION);
      if (phase === 'unstow' || phase === 'approach' || phase === 'align' || phase === 'insert') {
        expect(p, `charging during ${phase}`).toBe(0);
      }
      if (phase === 'retract' || phase === 'clear') {
        expect(p, `still charging during ${phase}`).toBe(1);
      }
    }
  });

  it('holds the vehicle until the arm is clear — not until charging ends', () => {
    let releasedAt = -1;
    let lastTetheredAt = -1;
    for (let t = 0; t <= DURATION; t += 0.25) {
      const { phase } = phaseAt(t, DURATION);
      if (isTethered(phase)) lastTetheredAt = t;
      if (vehicleMayMove(phase) && releasedAt < 0 && t > 1) releasedAt = t;
    }
    expect(lastTetheredAt).toBeGreaterThan(0);
    expect(releasedAt).toBeGreaterThan(lastTetheredAt);
    // the gap is the physical extract + retract, not an arbitrary delay
    expect(releasedAt - lastTetheredAt).toBeGreaterThan(8);
  });

  it('never lets a vehicle move while the connector is mated', () => {
    for (let t = 0; t <= DURATION; t += 0.1) {
      const { phase } = phaseAt(t, DURATION);
      if (isTethered(phase)) expect(vehicleMayMove(phase)).toBe(false);
    }
  });

  it('fails SAFE on an unknown phase rather than releasing the vehicle', () => {
    // A prior incident in this system: one unmapped enum word aborted every
    // decision while the caller reported success. Gates here are whitelists.
    for (const junk of ['', 'unknown', 'CHARGING', 'moving', null, undefined, 'stowed ']) {
      expect(vehicleMayMove(junk as string)).toBe(false);
    }
    expect(vehicleMayMove('stowed')).toBe(true);
    expect(vehicleMayMove('clear')).toBe(true);
  });

  it('survives a service shorter than one robot cycle without emitting nonsense', () => {
    const tiny = 5; // seconds — shorter than connect+disconnect
    for (let t = 0; t <= 60; t += 0.5) {
      const { phase, t: frac } = phaseAt(t, tiny);
      expect(NOMINAL_SEQUENCE).toContain(phase);
      expect(Number.isFinite(frac)).toBe(true);
      expect(frac).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('poses are physically sane throughout a real cycle', () => {
  it('keeps every joint inside its limits and the connector out of the bodywork', () => {
    const DURATION = 1200 + ROBOTIC_OVERHEAD_SECONDS;
    const port = portFor('veh-pose', 'waymo');
    const target = {
      port: portInArmFrame(port.along, port.height, CAR_HALF_WIDTH_M, 1),
      normal: { x: 0, y: 0, z: -1 },
    };
    const L = spec.limits;
    for (let t = 0; t <= DURATION; t += 2) {
      const { phase, t: frac } = phaseAt(t, DURATION);
      const pose = poseFor({ phase, t: frac }, target, spec);
      expect(pose.ok).toBe(true);
      const a = pose.angles;
      expect(a.j1).toBeGreaterThanOrEqual(L.j1[0]); expect(a.j1).toBeLessThanOrEqual(L.j1[1]);
      expect(a.j2).toBeGreaterThanOrEqual(L.j2[0]); expect(a.j2).toBeLessThanOrEqual(L.j2[1]);
      expect(a.j3).toBeGreaterThanOrEqual(L.j3[0]); expect(a.j3).toBeLessThanOrEqual(L.j3[1]);

      // the tip may never go PAST the flank plane except by the connector's own
      // insertion depth
      const tip = forwardTCP(a, spec);
      expect(tip.z).toBeLessThanOrEqual(target.port.z + 1e-6);
    }
  });

  it('refuses an out-of-envelope port instead of straining through the vehicle', () => {
    const target = {
      port: portInArmFrame(2.4, 0.75, CAR_HALF_WIDTH_M, 1), // way past the window
      normal: { x: 0, y: 0, z: -1 },
    };
    const pose = poseFor({ phase: 'charging', t: 0.5 }, target, spec);
    expect(pose.ok).toBe(false);
    expect(pose.engaged).toBe(false);
    // and it parks itself rather than reaching
    const tip = forwardTCP(pose.angles, spec);
    expect(tip.z).toBeLessThan(1.0);
  });
});
