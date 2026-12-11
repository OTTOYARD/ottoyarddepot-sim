import { poseStore } from '@/engine/motion/poseStore';
import { twinMotionDriver } from '@/engine/TwinMotionDriver';
import { useVehicleStore } from '@/store/vehicleStore';
import { useDepotStore } from '@/store/depotStore';
import { PLAN_UNITS_PER_METRE } from '@/lib/ottoChargeArm/cobotSpec';
import { portFor } from '@/lib/ottoChargeArm/chargePort';
import { vehiclePort } from '@/lib/ottoChargeArm/vehiclePort';
import { STATION_PRESETS, CAMERA_PRESETS, type StationPreset } from './cameraPresets';
import { activeSubjects, SpeedSampler, type RobotStation } from './stationActivity';
import { armAtWork, cleanAtWork, tireAtWork, washAtWork } from './robotAtWork';
import { openingPose, stationShot, type RobotState, type StationKind, type Subject, type V3 } from './stationShots';
import { carName } from './carName';

/**
 * THE LIVE DEPOT, AS THE CAMERA SEES IT: what is working at each station now, for the tour (CameraTour.tsx) and the
 * station presets (DepotScene3D). CameraTour samples liveSpeeds every frame. Reads only: the roster, the stalls, the
 * live poses, the cars' inlets and the motion driver's machine sessions.
 */

/** The cars' plan speeds over the last quarter second (wall clock): who is driving. */
export const liveSpeeds = new SpeedSampler(250);

/** What the machine at a stall or bay is doing, from the motion driver's session for it (the one the yard draws). */
function liveRobot(station: RobotStation, unitId: string): RobotState | undefined {
  if (station === 'chargeArm') { const s = twinMotionDriver.armSessionAt(unitId); return s ? armAtWork(s) : undefined; }
  if (station === 'cleanArm') { const s = twinMotionDriver.cleanSessionAt(unitId); return s ? cleanAtWork(s) : undefined; }
  if (station === 'wash') { const s = twinMotionDriver.washSessionAt(unitId); return s ? washAtWork(s) : undefined; }
  const s = twinMotionDriver.tireSessionAt(unitId);
  return s ? tireAtWork(s) : undefined;
}

/** What is working at every station right now. */
export function liveActiveSubjects(): Record<StationKind, Subject[]> {
  const roster = useVehicleStore.getState().vehicles;
  const vehicles = roster.map((v) => ({
    id: v.id, status: v.status, assignedStall: v.assignedStall, label: carName(v.id, v),
  }));
  // where a charger car's arm works: at its inlet, as ChargingArm aims it (the twin's port, else the generic band)
  const portAlong = (carId: string): number | undefined => {
    const tp = vehiclePort(carId);
    if (tp) return (tp.face === 'rear' ? -tp.length_m / 2 : tp.along_m) * PLAN_UNITS_PER_METRE;
    const v = roster.find((x) => x.id === carId);
    return v ? portFor(v.id, v.oem).along * PLAN_UNITS_PER_METRE : undefined;
  };
  return activeSubjects({
    vehicles, stalls: useDepotStore.getState().stalls, pose: (id) => poseStore.get(id), speed: liveSpeeds.speed,
    robot: liveRobot, portAlong,
  });
}

/**
 * Where a station preset puts the camera: the `n`-th station of its kind working now (counting round), at its opening
 * view, or the preset's fixed view when none is working. `follow` is the car to follow after framing ('Follow Car').
 */
export function resolveStationPreset(preset: StationPreset, n: number): { position: V3; target: V3; follow: string | null } {
  const kind = STATION_PRESETS[preset];
  const subjects = liveActiveSubjects()[kind];
  if (!subjects.length) return { ...CAMERA_PRESETS[preset], follow: null };
  const sub = subjects[((n % subjects.length) + subjects.length) % subjects.length];
  return { ...openingPose(stationShot(kind, 0, sub)), follow: kind === 'car' ? sub.carId ?? null : null };
}
