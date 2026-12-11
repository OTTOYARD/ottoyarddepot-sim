import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { poseStore } from '@/engine/motion/poseStore';
import { useVehicleStore } from '@/store/vehicleStore';
import { useDepotStore } from '@/store/depotStore';
import { useQCard } from '@/store/qCardStore';
import { useCameraFollow } from './cameraFollow';
import { useCameraCommands } from './cameraPresets';
import { liveActiveSubjects, liveSpeeds } from './liveStations';
import { TourPlanner, shotLengthMs } from './tourPlanner';
import { rideShot, shotPose, stationShot, type Shot, type StationKind, type V3 } from './stationShots';

/**
 * THE TOUR: one camera that cuts between the stations working right now, a new shot every 1.9 to 2.4 s, each a slow
 * move (Chase, 2026-12-10: "it will pan through all major stations rapidly", for screen recording). The edit is
 * tourPlanner.ts; this plays it. While it plays it owns the camera: the orbit controls are off (DepotScene3D), and a
 * preset, the stop button, or a tap on a car (which follows that car) ends it.
 *
 * Timing is wall clock, not frames, so the cuts keep their pace at any frame rate.
 *
 * It also keeps the cars' speeds (liveSpeeds, liveStations.ts), which the station presets read to find a moving car, so
 * it runs in every cockpit 3D view, touring or not. A VIEW choice only: it reads the roster, the stalls and the live poses, and
 * writes nothing but the camera and its own caption.
 */

const NO_ABSENT: ReadonlySet<StationKind> = new Set();
const NO_L2: ReadonlySet<StationKind> = new Set(['l2']);

/** How fast a ride shot's frame turns after its car, per second (a rigid chase whips round with every steer). */
const RIDE_TURN_RATE = 3;

export function CameraTour({ controls }: { controls: React.RefObject<OrbitControlsImpl> }) {
  const camera = useThree((s) => s.camera);
  const touring = useCameraCommands((s) => s.touring);
  const followId = useCameraFollow((s) => s.followId);
  const planner = useRef<TourPlanner | null>(null);
  const cur = useRef<{
    shot: Shot; t0: number; len: number; heading: number | null; lastMs: number;
    /** the ridden car's last pose, held if it leaves the roster mid-shot */
    held: { x: number; y: number; heading: number } | null;
  } | null>(null);

  // a new tour: a fresh edit, and a clean frame (no car followed, no card open)
  useEffect(() => {
    cur.current = null;
    if (!touring) { planner.current = null; return; }
    planner.current = new TourPlanner();
    useCameraFollow.getState().setFollow(null);
    useQCard.getState().close();
  }, [touring]);

  // a tap on a car follows it, and that ends the tour
  useEffect(() => {
    if (followId && useCameraCommands.getState().touring) useCameraCommands.getState().setTouring(false);
  }, [followId]);

  // Dev only: frame any station shot by hand, and see what is working (scripts that check the shots use these).
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as Record<string, unknown>;
    w.__stationShot = (kind: StationKind, angle = 0, i = 0, t = 0) => {
      const ctrl = controls.current;
      if (!ctrl) return null;
      const subs = liveActiveSubjects()[kind];
      const sub = subs.length ? subs[i % subs.length] : undefined;
      const shot = stationShot(kind, angle, sub);
      const p = shot.ride && poseStore.get(shot.ride.id) ? rideShot(shot, poseStore.get(shot.ride.id)!, t) : shotPose(shot, t);
      useCameraCommands.getState().setTouring(false);
      ctrl.object.position.set(...p.position);
      ctrl.target.set(...p.target);
      ctrl.update();
      return { label: shot.label, ...p };
    };
    w.__activeStations = () => Object.fromEntries(Object.entries(liveActiveSubjects()).map(([k, v]) => [k, v.map((s) => s.stallId ?? s.carId ?? '')]));
    return () => { delete w.__stationShot; delete w.__activeStations; };
  }, [controls]);

  // every frame: keep the speeds, and play the tour (after the follow (-2), before the ground floors (-0.5))
  useFrame(() => {
    const now = performance.now();
    liveSpeeds.sample(now, useVehicleStore.getState().vehicles, (id) => poseStore.get(id));
    const ctrl = controls.current;
    if (!touring || !ctrl || !planner.current) return;

    if (!cur.current || now - cur.current.t0 >= cur.current.len) {
      const hasL2 = useDepotStore.getState().stalls.some((s) => s.type === 'l2');
      const shot = planner.current.next(liveActiveSubjects(), hasL2 ? NO_ABSENT : NO_L2);
      cur.current = { shot, t0: now, len: shotLengthMs(Math.random()), heading: null, lastMs: now, held: null };
      useCameraCommands.getState().setCaption(shot.label);
    }
    const c = cur.current;
    const t = (now - c.t0) / c.len;
    let pose: { position: V3; target: V3 };
    const live = c.shot.ride ? poseStore.get(c.shot.ride.id) ?? c.held : undefined;
    if (c.shot.ride && live) {
      // ride with the car, the frame turning after it rather than snapping to every steer
      const dt = Math.min((now - c.lastMs) / 1000, 0.1);
      if (c.heading === null) c.heading = live.heading;
      else {
        const d = Math.atan2(Math.sin(live.heading - c.heading), Math.cos(live.heading - c.heading));
        c.heading += d * (1 - Math.exp(-dt * RIDE_TURN_RATE));
      }
      c.held = { x: live.x, y: live.y, heading: live.heading };
      pose = rideShot(c.shot, { x: live.x, y: live.y, heading: c.heading }, t);
    } else {
      pose = shotPose(c.shot, t);
    }
    c.lastMs = now;
    camera.position.set(...pose.position);
    ctrl.target.set(...pose.target);
    camera.lookAt(ctrl.target);
  }, -0.75);

  return null;
}
