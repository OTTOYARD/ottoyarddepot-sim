import { poseStore } from '@/engine/motion/poseStore';
import { useVehicleStore } from '@/store/vehicleStore';
import { useDepotStore } from '@/store/depotStore';
import { STATION_PRESETS, CAMERA_PRESETS, type StationPreset } from './cameraPresets';
import { activeSubjects, SpeedSampler } from './stationActivity';
import { openingPose, stationShot, type StationKind, type Subject, type V3 } from './stationShots';
import { carName } from './carName';

/**
 * THE LIVE DEPOT, AS THE CAMERA SEES IT: what is working at each station now, for the tour (CameraTour.tsx) and the
 * station presets (DepotScene3D). CameraTour samples liveSpeeds every frame. Reads only: the roster, the stalls and the
 * live poses.
 */

/** The cars' plan speeds over the last quarter second (wall clock): who is driving. */
export const liveSpeeds = new SpeedSampler(250);

/** What is working at every station right now. */
export function liveActiveSubjects(): Record<StationKind, Subject[]> {
  const vehicles = useVehicleStore.getState().vehicles.map((v) => ({
    id: v.id, status: v.status, assignedStall: v.assignedStall, label: carName(v.id, v),
  }));
  return activeSubjects({ vehicles, stalls: useDepotStore.getState().stalls, pose: (id) => poseStore.get(id), speed: liveSpeeds.speed });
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
