import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { generateStallsV2, chargerStallFrame, LIGHT_POLES, CANOPIES } from '@/lib/sitePlan';
import { hallRect } from '@/lib/structurePlan';
import { DCFC_CABINET_PU } from '@/lib/ottoChargeArm/cabinetEnvelope';
import { DECK_Y } from './coordUtils';
import { portFlank, chargerCabinet } from '@/lib/ottoChargeArm/depotPlacement';
import { parkedHeading } from '@/engine/TwinMotionDriver';
import { toWorld } from './coordUtils';
import { keepAboveGround } from './cameraGround';
import { XRAY_OFF_PITCH, XRAY_ON_PITCH } from './RoofXray';
import { CAMERA_PRESETS, STATION_PRESETS, STATION_PRESET_NAMES, OVERVIEW_PRESET_NAMES, stationPresetsFor } from './cameraPresets';
import { canopyRoofAt } from '@/lib/ottoCleanArm/cleanArmPlacement';
import {
  ANGLES, OVERVIEW_NAMES, STATION_KINDS, bearingOfHeading, carFramePoint, headingOfBearing, lensOf, orbitOf, overviewShot,
  planToWorld, rideShot, shotEase, shotPose, stallHeading, stationShot, type Shot, type StationKind, type Subject, type V3,
} from './stationShots';

/** A lens above this (1u over the charging halls' 13u ridge, ChargeHall.tsx) is clear of their walls. */
const HALL_RIDGE_CLEAR = 14;
const v = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2]);
const close = (a: readonly number[], b: readonly number[], eps = 1e-9) => a.every((x, i) => Math.abs(x - b[i]) < eps);

/** A box on the deck, in the plan: a charger cabinet, or a car parked on a fast-charger stall. */
interface DeckBox { x: number; y: number; fwd: { x: number; y: number }; hl: number; hw: number; top: number; stall: string; car: boolean }

/** Every fast-charger stall's cabinet and its parked car (10u x 4u x 3.4u high), in all three builds. */
function parkedBoxes(): DeckBox[] {
  const out: DeckBox[] = [];
  const seen = new Set<string>();
  for (const [d, l] of [[10, 30], [20, 15], [30, 0]]) {
    for (const st of generateStallsV2(d, l)) {
      const key = `${st.position.x},${st.position.y}`;
      if (st.type !== 'dcfc' || seen.has(key)) continue;
      seen.add(key);
      const h = stallHeading('dcfc', st.position);
      out.push({ x: st.position.x, y: st.position.y, fwd: { x: Math.cos(h), y: Math.sin(h) }, hl: 5, hw: 2, top: DECK_Y + 3.4, stall: st.id, car: true });
      const k = chargerCabinet('dcfc', st.position.x, st.position.y, st.position.angle);
      out.push({ x: k.x, y: k.y, fwd: k.along, hl: DCFC_CABINET_PU.width / 2, hw: DCFC_CABINET_PU.depth / 2,
        top: DECK_Y + DCFC_CABINET_PU.padHeight + DCFC_CABINET_PU.height, stall: st.id, car: false });
    }
  }
  return out;
}

/** The first box (other than the subject's own car) on the straight line from the lens to a point, or null. */
function hiddenBy(lens: readonly number[], to: readonly number[], boxes: DeckBox[], ownStall: string): string | null {
  for (let i = 1; i < 60; i++) {
    const q = i / 60;
    const w = [0, 1, 2].map((j) => lens[j] + (to[j] - lens[j]) * q);
    const px = 150 - w[0], py = 110 - w[2];
    for (const b of boxes) {
      if (b.car && b.stall === ownStall) continue;
      const dx = px - b.x, dy = py - b.y;
      const along = dx * b.fwd.x + dy * b.fwd.y, across = -dx * b.fwd.y + dy * b.fwd.x;
      if (Math.abs(along) <= b.hl && Math.abs(across) <= b.hw && w[1] >= DECK_Y && w[1] <= b.top) return `${b.car ? 'car' : 'cabinet'} ${b.stall}`;
    }
  }
  return null;
}

/** Every subject a station shot can be given in each build: every stall of its kind, parked as the driver parks it. */
function subjectsOf(kind: StationKind): Subject[] {
  const type = { chargeArm: 'dcfc', cleanArm: 'dcfc', l2: 'l2', wash: 'wash', service: 'service', staging: 'staging' }[kind as string];
  if (!type) return [];
  const seen = new Map<string, Subject>();
  for (const [dcfc, l2] of [[10, 30], [20, 15], [30, 0]]) {
    for (const st of generateStallsV2(dcfc, l2)) {
      if (st.type !== type) continue;
      seen.set(`${st.position.x},${st.position.y}`, { x: st.position.x, y: st.position.y, heading: stallHeading(st.type, st.position), stallId: st.id });
    }
  }
  return [...seen.values()];
}

describe('station shots: the frames', () => {
  it('turns a plan point into the world exactly as the scene does (coordUtils.toWorld)', () => {
    for (const [x, y, h] of [[0, 0, 0], [67.5, 116, 1.6], [204, 41, 2.2], [300, 220, 9]]) {
      expect(planToWorld(x, y, h)).toEqual(toWorld({ x, y }, h));
    }
  });

  it('reads a charger stall the way the site plan does: its nose along the stall frame, its left on the charge-port flank', () => {
    for (const st of generateStallsV2(30, 0).filter((s) => s.type === 'dcfc')) {
      const { x, y, angle } = st.position;
      const h = headingOfBearing(angle);
      expect(bearingOfHeading(h)).toBeCloseTo(angle % 360, 9);
      const nose = carFramePoint(x, y, h, 1, 0), left = carFramePoint(x, y, h, 0, 1);
      const f = chargerStallFrame(angle).fwd, port = portFlank(x, angle);
      expect(close([nose.x - x, nose.y - y], [f.x, f.y])).toBe(true);
      expect(close([left.x - x, left.y - y], [port.x, port.y])).toBe(true);
    }
  });

  it('puts the lens where the orbit says, and reads the orbit back from it', () => {
    const focus: V3 = [12, 3, -40];
    for (const o of [{ yaw: 0, pitch: 10, dist: 20 }, { yaw: 90, pitch: 45, dist: 8 }, { yaw: 217, pitch: 70, dist: 33 }]) {
      const back = orbitOf(lensOf(focus, o), focus);
      expect(back.yaw).toBeCloseTo(o.yaw, 9);
      expect(back.pitch).toBeCloseTo(o.pitch, 9);
      expect(back.dist).toBeCloseTo(o.dist, 9);
    }
    // compass: north is +Z, east is -X
    expect(close(lensOf([0, 0, 0], { yaw: 0, pitch: 0, dist: 1 }), [0, 0, 1])).toBe(true);
    expect(close(lensOf([0, 0, 0], { yaw: 90, pitch: 0, dist: 1 }), [-1, 0, 0])).toBe(true);
  });

  it('parks a staging subject as the motion driver parks the car: nose-in, tail to its aisle', () => {
    for (const st of generateStallsV2().filter((s) => s.type === 'staging')) {
      const want = parkedHeading('staging' as never, st.position.angle, st.position.x, st.position.y);
      const got = stallHeading('staging', st.position);
      expect(Math.cos(got - want), st.id).toBeCloseTo(1, 9);
    }
  });
});

describe('station shots: every one is a shot a person can watch', () => {
  /** every shot of every kind, every angle, every subject (and the default when none) */
  const all: Shot[] = [];
  for (const kind of STATION_KINDS) {
    for (let a = 0; a < ANGLES[kind]; a++) {
      all.push(stationShot(kind, a));
      for (const s of subjectsOf(kind)) all.push(stationShot(kind, a, s));
    }
  }
  for (const n of OVERVIEW_NAMES) all.push(overviewShot(n));

  it('keeps the lens and target above the ground through the whole move (cameraGround.ts never has to step in)', () => {
    let n = 0;
    for (const s of all) {
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const p = shotPose(s, t);
        expect(keepAboveGround(v(p.position), v(p.target)), `${s.kind} ${s.label} t=${t}`).toBe(false);
        n++;
      }
    }
    expect(n).toBeGreaterThan(400);
  });

  it('moves slowly: a turn of at most 30 degrees and a distance change of at most a quarter, so a 2 s shot never whips', () => {
    for (const s of all) {
      const turn = Math.abs(((s.to.yaw - s.from.yaw + 540) % 360) - 180);
      expect(turn, `${s.kind} ${s.label}`).toBeLessThanOrEqual(30);
      expect(Math.abs(s.to.dist - s.from.dist) / s.from.dist).toBeLessThanOrEqual(0.25);
      expect(Math.abs(s.to.pitch - s.from.pitch)).toBeLessThanOrEqual(6);
    }
  });

  it('never looks down at a pitch where the roofs may or may not show: under 32 degrees all through a shot, or over 40', () => {
    // RoofXray fades the roofs above 40 degrees and brings them back below 32. In between, whether the roofs in frame
    // show depends on the shot before, so the same shot would look different from one tour to the next.
    const deg = (r: number) => (r * 180) / Math.PI;
    for (const s of all) {
      const pitches = [0, 0.25, 0.5, 0.75, 1].map((t) => {
        const p = shotPose(s, t), d = v(p.target).sub(v(p.position)).normalize();
        return deg(Math.asin(-d.y));
      });
      const solid = pitches.every((x) => x < deg(XRAY_OFF_PITCH));
      const faded = pitches.every((x) => x > deg(XRAY_ON_PITCH));
      expect(solid || faded, `${s.kind} ${s.label}: ${pitches.map((x) => x.toFixed(1)).join(' ')}`).toBe(true);
    }
  });

  it('keeps every lens clear of the light poles, so none fills the foreground', () => {
    for (const s of all) {
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const lens = shotPose(s, t).position;
        const lx = 150 - lens[0], ly = 110 - lens[2];
        for (const p of LIGHT_POLES) expect(Math.hypot(lx - p.x, ly - p.y), `${s.kind} ${s.label} t=${t}`).toBeGreaterThan(4);
      }
    }
  });

  it('keeps every lens on one side of every hall wall for the whole move, and off the wall', () => {
    // A lens that crosses a wall mid-shot sweeps the wall's panel across the frame; one that grazes it fills a third.
    // Over the halls' ridge (13u, ChargeHall.tsx) a lens looks down on them, not through a wall.
    const halls = CANOPIES.map(hallRect);
    for (const s of all) {
      for (const h of halls) {
        const sides = new Set<boolean>();
        for (const t of [0, 0.25, 0.5, 0.75, 1]) {
          const lens = shotPose(s, t).position;
          if (lens[1] > HALL_RIDGE_CLEAR) continue;
          const lx = 150 - lens[0], ly = 110 - lens[2];
          const inside = lx > h.x0 && lx < h.x1 && ly > h.y0 && ly < h.y1;
          sides.add(inside);
          const off = inside
            ? Math.min(lx - h.x0, h.x1 - lx, ly - h.y0, h.y1 - ly)
            : Math.hypot(Math.max(h.x0 - lx, 0, lx - h.x1), Math.max(h.y0 - ly, 0, ly - h.y1));
          expect(off, `${s.kind} ${s.label} t=${t}`).toBeGreaterThan(1.5);
        }
        expect(sides.size, `${s.kind} ${s.label}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('keeps a charge-arm lens inside the hall of its stall (through a faded wall the shot reads veiled)', () => {
    const halls = CANOPIES.map(hallRect);
    for (const s of subjectsOf('chargeArm')) {
      const own = halls.find((h) => s.x > h.x0 && s.x < h.x1 && s.y > h.y0 && s.y < h.y1)!;
      for (let a = 0; a < ANGLES.chargeArm; a++) {
        for (const t of [0, 0.25, 0.5, 0.75, 1]) {
          const lens = shotPose(stationShot('chargeArm', a, s), t).position;
          const lx = 150 - lens[0], ly = 110 - lens[2];
          expect(lx > own.x0 && lx < own.x1 && ly > own.y0 && ly < own.y1, `${s.stallId} angle ${a} t=${t}`).toBe(true);
        }
      }
    }
  });

  it('keeps every lens more than 2.5u from every charger cabinet, so none fills the foreground', () => {
    const cabs: { x: number; y: number }[] = [];
    for (const [d, l] of [[10, 30], [20, 15], [30, 0]]) {
      for (const st of generateStallsV2(d, l)) if (st.type === 'dcfc') cabs.push(chargerCabinet('dcfc', st.position.x, st.position.y, st.position.angle));
    }
    // a lens 3u over a cabinet's top looks down past it
    const over = DECK_Y + DCFC_CABINET_PU.padHeight + DCFC_CABINET_PU.height + 3;
    for (const s of all) {
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const lens = shotPose(s, t).position;
        if (lens[1] > over) continue;
        const lx = 150 - lens[0], ly = 110 - lens[2];
        for (const c of cabs) expect(Math.hypot(lx - c.x, ly - c.y), `${s.kind} ${s.label} t=${t}`).toBeGreaterThan(2.5);
      }
    }
  });

  it('frames the charge arm from its own side of the car, past the end of its cabinet', () => {
    for (const s of subjectsOf('chargeArm')) {
      const port = portFlank(s.x, bearingOfHeading(s.heading));
      const cab = chargerCabinet('dcfc', s.x, s.y, bearingOfHeading(s.heading));
      for (let a = 0; a < ANGLES.chargeArm; a++) {
        const shot = stationShot('chargeArm', a, s);
        for (const t of [0, 1]) {
          const lens = shotPose(shot, t).position;
          const lx = 150 - lens[0], ly = 110 - lens[2]; // back to the plan
          // on the port side of the car
          expect((lx - s.x) * port.x + (ly - s.y) * port.y, s.stallId).toBeGreaterThan(3);
          // and not standing over the cabinet: more than 3u from its centre on the ground
          expect(Math.hypot(lx - cab.x, ly - cab.y), s.stallId).toBeGreaterThan(3);
        }
      }
    }
  });

  it('frames the charge arm squarely: its port, elbow and pedestal in the middle of the frame, on every stall, wherever the inlet is', () => {
    // Chase, 2026-12-11: "focuses more clearly on the robotic station and arms squarely in the view". The arm rides its
    // rail to the inlet: a Model Y's is 4.5u behind the car's centre, an I-PACE's 2.5u ahead (fleetModels specs).
    const cam = new THREE.PerspectiveCamera(45, 16 / 10, 0.5, 2000);
    const boxes = parkedBoxes();
    for (const s0 of subjectsOf('chargeArm')) {
      for (const pa of [-4.5, -3.9, -2.5, -1.6, 0, 2.5]) {
        const s = { ...s0, portAlong: pa };
        for (let a = 0; a < ANGLES.chargeArm; a++) {
          for (const t of [0, 0.5, 1]) {
            const p = shotPose(stationShot('chargeArm', a, s), t);
            cam.position.set(...p.position); cam.lookAt(v(p.target)); cam.updateMatrixWorld();
            for (const [name, left, up] of [['port', 2.1, 1.6], ['elbow', 4.6, 3.6], ['pedestal', 5.9, 1.2]] as const) {
              const k = carFramePoint(s.x, s.y, s.heading, pa, left);
              const w = planToWorld(k.x, k.y, up);
              const ndc = v(w).project(cam);
              const at = `${s.stallId} inlet ${pa} angle ${a} t=${t} ${name}`;
              // in the middle 70% of the frame (an end stall's shot, pulled in to stay inside its hall, spreads it most)
              expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y)), at).toBeLessThan(0.7);
              // and nothing stands between the lens and it: no charger cabinet, no car on another stall
              expect(hiddenBy(p.position, w, boxes, s.stallId!), at).toBeNull();
            }
          }
        }
      }
    }
  });

  it('frames the clean arm whole, from under the roof steel', () => {
    const cam = new THREE.PerspectiveCamera(45, 16 / 10, 0.5, 2000);
    for (const s of subjectsOf('cleanArm')) {
      for (let a = 0; a < ANGLES.cleanArm; a++) {
        for (const t of [0, 0.5, 1]) {
          const p = shotPose(stationShot('cleanArm', a, s), t);
          cam.position.set(...p.position); cam.lookAt(v(p.target)); cam.updateMatrixWorld();
          // its J1 under the canopy and its wand at either door
          for (const [left, up] of [[0, 7.4], [1.8, 2.4], [-1.8, 2.4]]) {
            const k = carFramePoint(s.x, s.y, s.heading, 0.4, left);
            const ndc = v(planToWorld(k.x, k.y, up)).project(cam);
            expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y)), `${s.stallId} angle ${a} t=${t}`).toBeLessThan(0.85);
          }
          // a lens over the roof looks down through the purlins (2026-12-11, the top-down view the beams crossed)
          const lx = 150 - p.position[0], ly = 110 - p.position[2];
          const c = CANOPIES.find((cc) => lx > cc.x && lx < cc.x + cc.w && ly > cc.y && ly < cc.y + cc.h);
          if (c) expect(p.position[1], `${s.stallId} angle ${a} t=${t}`).toBeLessThan(canopyRoofAt(Math.abs(lx - c.cx)) - 0.5);
        }
      }
    }
  });

  it('chases a car from far enough back to see where it goes (Chase: "captured too much by the back bumper")', () => {
    for (const a of [0, 1]) {
      const shot = stationShot('car', a, { x: 160, y: 176.7, heading: Math.PI, carId: 'c1' });
      for (const t of [0, 0.5, 1]) {
        const p = rideShot(shot, { x: 100, y: 100, heading: 0 }, t);
        const behind = -(150 - p.position[0] - 100); // the car faces plan east: behind is plan west
        // the car is 10u long: the lens stands at least 4u off its rear bumper, and 2 m up
        expect(behind, `angle ${a} t=${t}`).toBeGreaterThan(9);
        expect(p.position[1], `angle ${a} t=${t}`).toBeGreaterThan(4.2);
      }
    }
  });

  it('keeps every lens of a wash or service bay out of the wash machine\'s travel and its detail arms\' docks', () => {
    for (const kind of ['wash', 'service'] as const) {
      for (const s of subjectsOf(kind)) {
        for (let a = 0; a < ANGLES[kind]; a++) {
          for (const t of [0, 0.5, 1]) {
            const lens = shotPose(stationShot(kind, a, s), t).position;
            const ahead = s.y - (110 - lens[2]), across = Math.abs((150 - lens[0]) - s.x), up = lens[1];
            // the machine: 9.7u ahead to 14u behind, 6.8u each side plus its legs, up to 7.6u (washSpec)
            const inMachine = ahead < 9.7 + 1 && ahead > -15 && across < 7.6 && up < 7.8;
            // the docked detail arms: 10.9u ahead, 4.4u each side
            const atDock = Math.abs(ahead - 10.9) < 1.5 && Math.abs(across - 4.39) < 1.5 && up < 7;
            expect(inMachine || atDock, `${kind} ${s.stallId} angle ${a} t=${t}`).toBe(false);
          }
        }
      }
    }
  });

  it('eases only at the ends: the move never stands still', () => {
    expect(shotEase(0)).toBe(0);
    expect(shotEase(1)).toBe(1);
    for (let t = 0; t < 1; t += 0.05) expect(shotEase(t + 0.05) - shotEase(t)).toBeGreaterThan(0.03);
  });

  it('rides a moving car: the lens stays behind it as it turns', () => {
    const shot = stationShot('car', 0, { x: 160, y: 176.7, heading: Math.PI, carId: 'c1', label: 'twin-sim-001' });
    expect(shot.ride?.id).toBe('c1');
    expect(shot.label).toBe('Car · twin-sim-001');
    for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const p = rideShot(shot, { x: 100, y: 100, heading }, 1);
      const nose = carFramePoint(100, 100, heading, 1, 0);
      const fwd = [nose.x - 100, nose.y - 100];
      const lens = [150 - p.position[0] - 100, 110 - p.position[2] - 100];
      expect(lens[0] * fwd[0] + lens[1] * fwd[1]).toBeLessThan(-5); // behind
    }
  });
});

describe('the camera presets', () => {
  it('has 3 overviews and a station preset for every station', () => {
    expect(OVERVIEW_PRESET_NAMES).toEqual(['Bird Eye', 'Aerial', 'Hero']);
    expect(new Set(Object.values(STATION_PRESETS))).toEqual(new Set(STATION_KINDS));
    for (const n of [...OVERVIEW_PRESET_NAMES, ...STATION_PRESET_NAMES]) expect(CAMERA_PRESETS[n]).toBeDefined();
  });

  it('opens each station preset on its own station when nothing works there', () => {
    expect(CAMERA_PRESETS['Charge Arm'].target).toEqual(shotPose(stationShot('chargeArm', 0), 0).target.map((n) => Math.round(n * 100) / 100));
    // Charge Arm looks at canopy A's DCFC-03; Wash into wash bay 2; Service into service bay 1
    const plan = (p: V3) => ({ x: 150 - p[0], y: 110 - p[2] });
    expect(plan(CAMERA_PRESETS.Wash.target).x).toBeCloseTo(186, 6);
    expect(plan(CAMERA_PRESETS.Service.target).x).toBeCloseTo(120, 6);
  });

  it('offers no L2 Charger where the depot has no standard charger (the 30-post build)', () => {
    expect(stationPresetsFor(true)).toContain('L2 Charger');
    expect(stationPresetsFor(false)).not.toContain('L2 Charger');
    expect(stationPresetsFor(false)).toHaveLength(STATION_PRESET_NAMES.length - 1);
  });
});
