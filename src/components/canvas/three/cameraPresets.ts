import { create } from 'zustand';
import {
  OVERVIEW_FRAMINGS, OVERVIEW_NAMES, openingPose, rounded, stationShot, type OverviewName, type StationKind, type V3,
} from './stationShots';

/**
 * THE 3D VIEW'S CAMERAS (Chase, 2026-12-10): "instead of generic camera angles within the simulator, there should be
 * 1-3 overhead/hero shots and then all other angles need to be specific shots of service stations and vehicles and
 * stalls. Then, i need one angle that when selected it pans between all camera stations with activities and services
 * mid-operation, and toggles every 1.5-2 seconds."
 *
 *   - 3 OVERVIEWS of the whole depot: Bird Eye, Aerial, Hero (stationShots.OVERVIEW_FRAMINGS).
 *   - 11 STATIONS, each a shot of one kind of station from its own recipe (stationShots.stationShot). Pressed, a station
 *     preset frames the station of its kind that is working now (a car on a fast charger, a car under a wash machine,
 *     a car in the arrival arch), and the next working one on the next press. With none working it frames the fixed
 *     view below. 'Follow Car' frames a moving car from behind and follows it.
 *   - The TOUR (CameraTour.tsx): cuts between the working stations every 1.9 to 2.4 s, for screen recording.
 *
 * toWorld negates X (east = -X) to un-mirror the scene, so the overviews view from the SOUTH (z < 0): north up, east
 * right, as the 2D plan reads.
 */

/** Each station preset and the station it frames. */
export const STATION_PRESETS = {
  'Arrival': 'arrival',
  'Charge Arm': 'chargeArm',
  'DCFC Hall': 'dcfcHall',
  'Clean Arm': 'cleanArm',
  'L2 Charger': 'l2',
  'Wash': 'wash',
  'Service': 'service',
  'Bay Exit': 'bayExit',
  'Staging': 'staging',
  'Follow Car': 'car',
  'Exit': 'exit',
} as const satisfies Record<string, StationKind>;
export type StationPreset = keyof typeof STATION_PRESETS;

export const OVERVIEW_PRESET_NAMES = OVERVIEW_NAMES;
export const STATION_PRESET_NAMES = Object.keys(STATION_PRESETS) as StationPreset[];

/**
 * Every preset's fixed framing: an overview's own, and a station's opening view of its default stall or place (what
 * the preset shows when nothing is working there). The tests hold every one of these above the ground and clear of
 * the city (cameraGround.test.ts, cityPlan.test.ts).
 */
export const CAMERA_PRESETS: Record<OverviewName | StationPreset, { position: V3; target: V3 }> = {
  ...OVERVIEW_FRAMINGS,
  ...(Object.fromEntries(STATION_PRESET_NAMES.map((name) => {
    const p = openingPose(stationShot(STATION_PRESETS[name], 0));
    return [name, { position: rounded(p.position), target: rounded(p.target) }];
  })) as Record<StationPreset, { position: V3; target: V3 }>),
};

export type CameraPreset = OverviewName | StationPreset;
export const CAMERA_PRESET_NAMES: CameraPreset[] = [...OVERVIEW_PRESET_NAMES, ...STATION_PRESET_NAMES];

export function isStationPreset(p: CameraPreset): p is StationPreset {
  return p in STATION_PRESETS;
}

/** The station presets a depot with (or without) standard chargers has: the 30-post build has none (chargerBuild.ts),
 *  so it has no 'L2 Charger'. */
export function stationPresetsFor(hasL2: boolean): StationPreset[] {
  return hasL2 ? STATION_PRESET_NAMES : STATION_PRESET_NAMES.filter((n) => STATION_PRESETS[n] !== 'l2');
}

/**
 * Camera commands from OUTSIDE the 3D view (the phone cockpit's camera menu) and the tour's state. A preset request
 * is a counter, not just the name, so asking for the same preset twice frames it twice (and a station preset steps to
 * its next working station). A view choice only: nothing in the world reads any of it.
 */
interface CameraCommands {
  request: { preset: CameraPreset; n: number } | null;
  /** Frame a preset. It ends the tour. */
  frame: (preset: CameraPreset) => void;
  /** The tour (CameraTour.tsx) is driving the camera. */
  touring: boolean;
  setTouring: (on: boolean) => void;
  /** What the tour's current shot shows (its caption), or null. */
  caption: string | null;
  setCaption: (caption: string | null) => void;
}
export const useCameraCommands = create<CameraCommands>((set) => ({
  request: null,
  frame: (preset) => set((s) => ({ touring: false, caption: null, request: { preset, n: (s.request?.n ?? 0) + 1 } })),
  touring: false,
  setTouring: (touring) => set(touring ? { touring } : { touring, caption: null }),
  caption: null,
  setCaption: (caption) => set({ caption }),
}));
