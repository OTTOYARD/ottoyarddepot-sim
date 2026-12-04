/**
 * The Robotics tab's data and words: the CAD manifest and bills of materials (cad/build.py -> public/cad), the
 * user's five robotic functions mapped onto the three machines, each machine's pose presets, and the steps each
 * one runs. Pose presets and steps are read from the twin's OWN code (cobotIK, cleanArmPose, washPose, the phase
 * tables), never restated here, so the CAD on screen moves the way the depot's robots move.
 *
 * Viewer copy is ASD-STE100 (AGENTS.md). No product names (publicNames.test.ts).
 */
import {
  CYCLE_MODEL as CELL_MODEL, TIRE_VEHICLES as CELL_VEHICLES, cellAngles, cellCheckState, cellCycle, cellGripState, cellHome, cellWallState,
} from '@/lib/ottoTire/tireCellProgram';
import { WALL as CELL_WALL } from '@/lib/ottoTire/tireCellSpec';
import { ARM_REACH, BASE_JOINT_NAMES, HEAD_JOINT_NAMES, headIK, solveMate } from '@/lib/ottoChargeArm/mateSolver';
import { FLEET_SPECS } from '@/lib/fleetModels';
import { mateTarget } from '@/lib/fleetModels/ports';
import { NOMINAL_SEQUENCE, ARM_TIMING_DEFAULTS } from '@/lib/ottoChargeArm/armStateMachine';
import { poseForPhase } from '@/lib/ottoChargeArm/armMotion';
import { STOWED, solveIK } from '@/lib/ottoChargeArm/cobotIK';
import { FLANK_STANDOFF_M, MOUNT_HEIGHT_M, METRES_PER_PLAN_UNIT } from '@/lib/ottoChargeArm/cobotSpec';
import { CLEAN_CHAIN, CLEAN_PHASE_S, CLEAN_SIDE_NOMINAL_S, MAST_FOOT_MAX, type CleanPhase, type GenericCleanPhase } from '@/lib/ottoCleanArm/cleanArmSpec';
import { cleanJointsAt, sidesFor, type CleanJoints } from '@/lib/ottoCleanArm/cleanArmPose';
import { programPoseAt, type WashPose } from '@/lib/ottoWash/washPose';
import { DOCK_DY_M } from '@/lib/ottoWash/detailArm';
import {
  CABIN_HOLD_NOMINAL_S, PASS_NOMINAL_S, WASH_GANTRY as WG, WASH_PHASE_S, washChain, isPass, type WashPhase,
} from '@/lib/ottoWash/washSpec';
import { CYCLE_MODEL, TIRE_VEHICLES, gripState, homeState, needsSocketSwap, tireAngles, tireCycle } from '@/lib/ottoTire/tireProgram';

// ── files ──────────────────────────────────────────────────────────────────

export type RobotKey = 'charge_arm' | 'clean_arm' | 'wash_gantry' | 'tire_bay' | 'tire_cell';
/** The machines the yard draws and the twin plays. */
export const ROBOT_KEYS: readonly RobotKey[] = ['charge_arm', 'clean_arm', 'wash_gantry', 'tire_bay'];
/**
 * Every machine the CAD builds and the Robotics tab shows: the yard's 4 and OTTO-TIRE v2 (`tire_cell`, 2 robot arms and a
 * wheel wall; docs/OTTO-TIRE-V2-DESIGN.md). v2 is drawn beside v1 until the yard switches to it.
 */
export const CAD_KEYS: readonly RobotKey[] = [...ROBOT_KEYS, 'tire_cell'];

export interface ManifestRobot {
  key: RobotKey;
  title: string;
  frame: string;
  files: { glb: string; step: string; bom: string; csv: string; depot: string; near?: string; cables?: string };
  bytes: { glb: number; stepZip: number; step: number; depot: number };
  mesh: { vertices: number; triangles: number; meshes: number; nodes: number };
  /** the depot model the yard draws (the parts you can see from the yard, coarse): cadDepot.ts */
  depotMesh: { vertices: number; triangles: number; meshes: number; nodes: number };
  depotSha256: string;
  /** the detail model the yard draws near the camera (every visible part): cadDetail.ts */
  nearMesh?: { vertices: number; triangles: number; meshes: number; nodes: number };
  nearSha256?: string;
  totals: BomTotals;
  glbSha256: string;
  subsystems: { id: string; name: string }[];
  /** the cable schedule's size (cad/otto_cad/cables.py): its lines, their route and their order lengths, metres */
  cables?: { lines: number; routeM: number; orderM: number };
}
export interface Manifest { generator: string; specVersion: number; units: { cad: string; glb: string }; robots: ManifestRobot[] }

export interface BomTotals {
  parts: number; uniqueParts: number; fasteners: number; massKg: number; boughtLines: number; madeLines: number;
  referenceLines?: number;
}
export interface BomLine {
  id: string; name: string; category: string; make: 'make' | 'buy';
  standard: string; size: string; grade: string; material: string; materialKey: string;
  qty: number; massKg: number; totalMassKg: number; torqueNm: number | null; reference?: boolean;
  function: string; spec: Record<string, string>; uses: { sub: string; qty: number }[];
}
export interface BomSubsystem {
  id: string; name: string; function: string; how: string[]; specs: Record<string, string>; group: string; order: number;
  partCount: number; fastenerCount: number; massKg: number; uniqueParts: number;
}
export interface TorqueRow { distalMassKg: number; torqueNm: number; gear: string; repeatedPeakNm: number; margin: number }
export interface TorqueBudget {
  method: string;
  J3: TorqueRow;
  J2: TorqueRow & {
    gearWorstNm: number;
    balancer: { type: string; forceExtendedN: number; forceAt90N: number; strokeMm: number; travelDeg: number };
    curve: { deg: number; gravityNm: number; balancerNm: number; gearNm: number }[];
  };
  serviceWindowJ2Deg: { min: number; max: number } | null;
}
/** One piece of a line's route (cad/otto_cad/cables.py, Run): how its length is known, what carries it, how long. */
export interface CableRun {
  kind: 'drawn' | 'conduit' | 'chain' | 'boot' | 'reel' | 'loop' | 'duct' | 'arm' | 'site';
  /** the bill of materials' id it is drawn as or runs in ('' for none) */
  via: string;
  where: string;
  mm: number;
  /** +/- mm: what its place in a duct can change */
  tol: number;
  /** its tightest centreline bend here, mm */
  bend: number | null;
  moving: boolean;
  /** a reel's or a stretch line's length out over the twin's poses, mm */
  range: [number, number] | null;
}
/** One line of the cable schedule: a cable, hose or tube, once, from the device it leaves to the one it reaches. */
export interface CableLine {
  id: string; name: string; kind: string; od: number; spec: string; from: string; to: string; sub: string;
  runs: CableRun[];
  routeMm: number; tolMm: number;
  /** the length to make off at each end, and why */
  tails: { a: number; b: number; basis: string };
  /** route + tolerance + tails, rounded up to 100 mm */
  orderMm: number;
  bendMm: { fixed: number; moving: number; tightestFixed: number | null; tightestMoving: number | null };
  pieces: string[]; notes: string[];
  /** what the model does not yet route or decide */
  open: string[];
}
export interface Bom {
  robot: RobotKey; title: string; frame: string; units: { cad: string; glb: string };
  totals: BomTotals; subsystems: BomSubsystem[]; lines: BomLine[]; notes: { torque_budget?: TorqueBudget };
  /** the cable schedule (cad/otto_cad/cables.py) */
  cables?: CableLine[];
}

export const CAD_BASE = '/cad/';
export const cadUrl = (file: string): string => `${CAD_BASE}${file}`;

export async function fetchManifest(fetcher: typeof fetch = fetch): Promise<Manifest> {
  const r = await fetcher(cadUrl('manifest.json'));
  if (!r.ok) throw new Error(`The CAD list did not load (${r.status}).`);
  return (await r.json()) as Manifest;
}

/** cad/clash.py's report for one robot: every placed part against every other, at the stowed pose and the twin's poses. */
export interface ClashPart { item: string; part: string; name: string; sub: string }
export interface ClashReport {
  robot: RobotKey; glbSha256?: string; poses: string[]; pairsChecked: number; contactPairs: number;
  counts: { thread: number; seal: number; ring: number; mesh?: number; context: number; clash: number };
  clashes: { kind: string; a: ClashPart; b: ClashPart; volumeMm3: number; poses: string[] }[];
  floating: ClashPart[][];
}

/** The clash report, or null when it is missing (the tab still works without it). */
export async function fetchClash(robot: ManifestRobot, fetcher: typeof fetch = fetch): Promise<ClashReport | null> {
  try {
    const r = await fetcher(cadUrl(`${robot.key}.clash.json`));
    if (!r.ok) return null;
    return (await r.json()) as ClashReport;
  } catch {
    return null;
  }
}

export async function fetchBom(robot: ManifestRobot, fetcher: typeof fetch = fetch): Promise<Bom> {
  const r = await fetcher(cadUrl(robot.files.bom));
  if (!r.ok) throw new Error(`The parts list did not load (${r.status}).`);
  return (await r.json()) as Bom;
}

// ── words ──────────────────────────────────────────────────────────────────

export const ROBOT_INFO: Record<RobotKey, { name: string; short: string; summary: string[] }> = {
  charge_arm: {
    name: 'OTTO-CHARGE ARM',
    short: 'Charge arm',
    summary: [
      'A 6-axis robot arm at each fast charger.',
      'It finds the charge port, pushes the DC connector in and locks it.',
      'It lets go when the charge ends. The car cannot move until the arm is home.',
    ],
  },
  clean_arm: {
    name: 'OTTO-CLEAN ARM',
    short: 'Cabin clean arm',
    summary: [
      'An overhead arm over each fast charger. It vacuums the cabin while the car charges.',
      'It swings in a plane 1.8 m above the roof. Only the wand goes into the car, and only through a door.',
    ],
  },
  wash_gantry: {
    name: 'OTTO-WASH',
    short: 'Wash bay machine',
    summary: [
      'A touchless wash line in each wash bay. The car stands still and the machines move round it.',
      'A gantry makes 6 passes: pre-soak, 2 water-jet passes, rinse, 2 dry passes. Then it stows at the entrance.',
      'Then 2 six-axis arms come from the exit end, one each side, and polish each sensor with a soft pad.',
      'No brush touches the car. The doors stay shut.',
    ],
  },
  tire_bay: {
    name: 'OTTO-TIRE',
    short: 'Wheel service bay',
    summary: [
      'A wheel change line in each service bay. The lift rises out of the floor and lifts the car 0.5 m.',
      'A portal on 2 floor rails carries 2 wheel robots, one each side of the car.',
      'Each head takes off the 5 nuts and keeps each one in its socket. It sets the old wheel in a rack and puts on a new one.',
      'It tightens each nut to the car\'s torque. Its cameras check each step.',
    ],
  },
  tire_cell: {
    name: 'OTTO-TIRE v2',
    short: 'Wheel service cell',
    summary: [
      'The next design of the wheel service bay: 2 robot arms and a wheel wall. The yard still draws v1.',
      'An arm on a floor track stands each side of the car. Each carries the wheel head.',
      'A wheel that comes off goes into the wall. A new wheel comes out of the wall.',
      'In a rotation each wheel moves between the front and the rear on its own side.',
    ],
  },
};

/** The five robotic functions Chase named, each found in the machine and subsystems that do it. */
export interface RoboticFunction { id: string; label: string; robot: RobotKey; subs: string[] }
export const FUNCTIONS: readonly RoboticFunction[] = [
  { id: 'charge', label: 'Robotic charging', robot: 'charge_arm', subs: ['TOOL', 'WRIST', 'J2'] },
  { id: 'interior', label: 'Interior', robot: 'clean_arm', subs: ['NOZZLE', 'WAND', 'WRIST'] },
  { id: 'vacuum', label: 'Vacuum', robot: 'clean_arm', subs: ['VAC', 'WAND', 'NOZZLE'] },
  { id: 'overhead', label: 'Overhead cleaning', robot: 'clean_arm', subs: ['J1', 'LINK1', 'J2', 'LINK2', 'MAST'] },
  { id: 'wash', label: 'Wash bay', robot: 'wash_gantry', subs: ['ARCH', 'DRYER', 'POLISH'] },
  { id: 'wash_wipe', label: 'Wash bay sensor polish', robot: 'wash_gantry', subs: ['POLISH', 'WRIST', 'TRACK', 'DOCK'] },
  { id: 'wash_overhead', label: 'Wash bay overhead', robot: 'wash_gantry', subs: ['DRYER', 'ARCH'] },
  { id: 'tire', label: 'Wheel change', robot: 'tire_bay', subs: ['NUTS', 'GRIP', 'HEAD'] },
  { id: 'tire_lift', label: 'Service bay lift', robot: 'tire_bay', subs: ['LIFT', 'ARMS', 'PADS'] },
];

export const CATEGORY_LABEL: Record<string, string> = {
  structure: 'Structure', drive: 'Drive', bearing: 'Bearing', sensor: 'Sensor', electrical: 'Electrical',
  fluid: 'Fluid', tool: 'Tool', seal: 'Seal', fastener: 'Fastener',
};

// ── numbers ────────────────────────────────────────────────────────────────

export const fmtKg = (kg: number): string =>
  kg >= 100 ? `${Math.round(kg).toLocaleString('en-US')} kg` : kg >= 1 ? `${kg.toFixed(1)} kg` : `${Math.round(kg * 1000)} g`;
export const fmtNm = (nm: number): string => `${Math.round(nm).toLocaleString('en-US')} N·m`;
export const fmtMB = (bytes: number): string => `${(bytes / 1e6).toFixed(1)} MB`;

/** Bill-of-materials lines for a subsystem (or all), filtered by a search string and the fasteners switch. */
export function filterLines(lines: readonly BomLine[], opts: { sub?: string | null; query?: string; fasteners?: 'all' | 'only' | 'none' }): BomLine[] {
  const q = (opts.query ?? '').trim().toLowerCase();
  return lines.filter((l) => {
    if (l.reference) return false;
    if (opts.sub && !l.uses.some((u) => u.sub === opts.sub)) return false;
    if (opts.fasteners === 'only' && l.category !== 'fastener') return false;
    if (opts.fasteners === 'none' && l.category === 'fastener') return false;
    if (!q) return true;
    return [l.name, l.id, l.size, l.standard, l.grade, l.material, l.function].some((s) => s.toLowerCase().includes(q));
  });
}

/** How many of a line a subsystem uses (or the whole robot). */
export const qtyIn = (l: BomLine, sub?: string | null): number =>
  sub ? (l.uses.find((u) => u.sub === sub)?.qty ?? 0) : l.qty;

/** The part ids that are fasteners (for the viewer's fastener switch). */
export const fastenerIds = (bom: Bom): Set<string> => new Set(bom.lines.filter((l) => l.category === 'fastener').map((l) => l.id));

/** The CAD model's stall faces this way (liveFollow.MODEL_TOWARD = -1): the arm stands on the car's left. */
const MODEL_ARM_ON_CARS_RIGHT = false;

// ── poses, from the twin's own code ────────────────────────────────────────

export interface PosePreset { id: string; label: string; angles: Record<string, number> }

/** A port on the near flank, rear quarter, at a typical inlet height: the IK target for the "connected" preset. */
export const SAMPLE_PORT = { along: 0.72, height: 0.7 } as const;

function chargePoses(): PosePreset[] {
  const port = { x: SAMPLE_PORT.along, y: SAMPLE_PORT.height - MOUNT_HEIGHT_M, z: FLANK_STANDOFF_M };
  const ik = solveIK(port, { x: 0, y: 0, z: -1 });
  const j = (a: { j1: number; j2: number; j3: number; j4: number; j5: number; j6: number }) =>
    ({ J1: a.j1, J2: a.j2, J3: a.j3, J4: a.j4, J5: a.j5, J6: a.j6 });
  // No "straight up" (all joints 0) preset: the flex links that carry the charge current across the joints are sized
  // for the poses the twin plays (cadFlex.test.ts), and straight up is not one of them.
  // The connected preset, with the head's CCS1 connector forward on that inlet.
  const hk = headIK(port, { x: 0, y: 0, z: -1 }, 'CCS1');
  const out: PosePreset[] = [
    { id: 'stowed', label: 'Stowed', angles: j(STOWED) },
    { id: 'connected', label: 'Connected', angles: { ...j(hk.ik), [HEAD_JOINT_NAMES.CCS1]: ARM_REACH.headStrokeM } },
    { id: 'connected_axis', label: 'Tool axis on the port, both connectors back', angles: j(ik) },
  ];
  // One preset a fleet vehicle, on this model's stall side: the base where the mate puts it, the connector the car
  // takes forward (mateSolver.solveMate, from the fleet models' own port facts).
  for (const spec of FLEET_SPECS) {
    const t = mateTarget(spec);
    if (!t) continue;
    const m = solveMate(t, MODEL_ARM_ON_CARS_RIGHT);
    if (!m.ok || !m.ik || !m.head) continue;
    out.push({
      id: `mate_${spec.key}`, label: `Connected: ${spec.name}`,
      angles: { ...j(m.ik), [BASE_JOINT_NAMES[1]]: m.slideM, [BASE_JOINT_NAMES[2]]: m.crossM, [HEAD_JOINT_NAMES[m.head]]: ARM_REACH.headStrokeM },
    });
    // and the base there with the arm still folded: the carriage travels with the arm stowed
    out.push({
      id: `base_${spec.key}`, label: `Base at the inlet, arm folded: ${spec.name}`,
      angles: { ...j(STOWED), [BASE_JOINT_NAMES[1]]: m.slideM, [BASE_JOINT_NAMES[2]]: m.crossM },
    });
  }
  return out;
}

/** The clean arm's joints as the CAD's nodes take them (buildCleanArm.poseCleanArm's mapping). */
/** The clean arm wand's sliding tubes (cad clean_arm.WAND_SLIDES; the twin draws 2): each takes a third of the reach. */
export const CLEAN_WAND_SLIDES = 3;

export function cleanAngles(q: CleanJoints): Record<string, number> {
  const E = Math.max(0, MAST_FOOT_MAX - q.foot);
  const out: Record<string, number> = {
    CA_J1: -q.t1, CA_J2: -q.t2, CA_J3: -(q.yaw - q.t1 - q.t2),
    CA_Mast2: E / 2, CA_Mast3: E / 2, CA_Pitch: q.pitch, CA_Nozzle: q.nozzle,
  };
  for (let k = 2; k <= CLEAN_WAND_SLIDES + 1; k++) out[`CA_Wand${k}`] = q.ext / CLEAN_WAND_SLIDES;
  return out;
}

function cleanPoses(): PosePreset[] {
  const sides = sidesFor(1);
  return [
    { id: 'home', label: 'Home', angles: cleanAngles(cleanJointsAt('home', 0, sides)) },
    { id: 'reach', label: 'Over side A', angles: cleanAngles(cleanJointsAt('descend_a', 1, sides)) },
    { id: 'clean', label: 'In the cabin', angles: cleanAngles(cleanJointsAt('clean_a', 0.35, sides)) },
  ];
}

/** The top air knife's lift column stages (cad wash_gantry.TOP_SLIDES): each takes a third of the lift. */
export const WASH_TOP_SLIDES = 3;

/** The wash bay's moving parts as the CAD's nodes take them, at a phase of the program played from its start. */
export function washAngles(phase: WashPhase, t: number): Record<string, number> {
  return washJoints(programPoseAt(phase, t));
}

/**
 * The wash bay's moving parts as the CAD's nodes take them, from a pose of the twin's bay: the gantry and its knives
 * (plan units -> metres), and each detail arm's carriage (metres from its dock) and six joints (radians). The east arm
 * is the CAD's 'L', the west its 'R' (the CAD's +X is west).
 */
export function washJoints(p: WashPose): Record<string, number> {
  const m = METRES_PER_PLAN_UNIT;
  const out: Record<string, number> = { GANTRY: -p.dy * m };
  for (let k = 1; k <= WASH_TOP_SLIDES; k++) out[`DRYER_TOP${k}`] = (WG.dryer.top.retractY - p.dryerTopY) * m / WASH_TOP_SLIDES;
  for (const s of ['L', 'R']) out[`DRYER_SIDE_${s}`] = (WG.dryer.side.retractX - p.dryerSideX) * m;
  p.arms.forEach((a, i) => {
    const s = i === 0 ? 'L' : 'R';
    out[`DARM_${s}_RAIL`] = a.rail - DOCK_DY_M;
    out[`DARM_${s}_J1`] = a.q.j1; out[`DARM_${s}_J2`] = a.q.j2; out[`DARM_${s}_J3`] = a.q.j3;
    out[`DARM_${s}_J4`] = a.q.j4; out[`DARM_${s}_J5`] = a.q.j5; out[`DARM_${s}_J6`] = a.q.j6;
  });
  return out;
}

function washPoses(): PosePreset[] {
  return [
    { id: 'home', label: 'Home', angles: washAngles('home', 1) },
    { id: 'jet', label: 'Wash pass', angles: washAngles('wash_1', 0.5) },
    { id: 'dry', label: 'Dry pass', angles: washAngles('dry_1', 0.45) },
    { id: 'wipe_roof', label: 'Polish the roof lidar', angles: washAngles('wipe_roof', 0.19) },
    { id: 'wipe_front', label: 'Polish the front sensors', angles: washAngles('wipe_front', 0.25) },
    { id: 'wipe_sides', label: 'Polish a side camera', angles: washAngles('wipe_sides', 0.58) },
  ];
}

/** The service bay's machine, from its own program (ottoTire/tireProgram): the steps' end states, and each fleet model's
 *  grip on its front and rear wheels. */
function tirePoses(): PosePreset[] {
  const cyc = tireCycle(TIRE_VEHICLES.find((v) => v.key === CYCLE_MODEL)!);
  const end = (id: string) => cyc.steps.find((s) => s.id === id)!.end;
  const out: PosePreset[] = [
    { id: 'home', label: 'Home', angles: tireAngles(homeState()) },
    { id: 'arms_out', label: 'Lift arms under the car', angles: tireAngles(end('arms_out')) },
    { id: 'lift_up', label: 'Car lifted 0.5 m', angles: tireAngles(end('lift_up')) },
    { id: 'cover_off', label: 'Cover off', angles: tireAngles(end('f_cover_off')) },
    { id: 'cover_nest', label: 'Cover in its nest', angles: tireAngles(end('f_cover_nest')) },
    { id: 'nuts_on', label: 'Sockets on the nuts', angles: tireAngles(end('f_nuts_on')) },
    { id: 'wheel_off', label: 'Wheel off', angles: tireAngles(end('f_pull')) },
    { id: 'rack_old', label: 'Old wheel in its rack', angles: tireAngles(end('f_rack_down')) },
    { id: 'rack_new', label: 'New wheel out of its rack', angles: tireAngles(end('f_new_up')) },
  ];
  for (const v of TIRE_VEHICLES) {
    out.push({ id: `grip_${v.key}_front`, label: `Front wheel held: ${v.name}`, angles: tireAngles(gripState(v, 'front')) });
    out.push({ id: `grip_${v.key}_rear`, label: `Rear wheel held: ${v.name}`, angles: tireAngles(gripState(v, 'rear')) });
    if (needsSocketSwap(v.facts)) {
      const c = tireCycle(v);
      // not 'sock_out_take': the CAD's head always carries its 21 mm set, and there it would stand in the 17 mm sockets
      for (const id of ['sock_out_put_line', 'sock_out_put', 'sock_out_put_back', 'sock_out_take_line', 'sock_out_take_back']) {
        out.push({ id: `${id}_${v.key}`, label: `Socket change (${id.replace(/_/g, ' ')}): ${v.name}`,
          angles: tireAngles(c.steps.find((s) => s.id === id)!.end) });
      }
    }
  }
  return out;
}

/** OTTO-TIRE v2, from its own program (ottoTire/tireCellProgram). */
function cellPoses(): PosePreset[] {
  const v0 = CELL_VEHICLES.find((v) => v.key === CELL_MODEL)!;
  const cyc = cellCycle(v0);
  const end = (id: string) => cyc.steps.find((s) => s.id === id)!.end;
  const out: PosePreset[] = [
    { id: 'home', label: 'Home', angles: cellAngles(cellHome()) },
    { id: 'lift_up', label: 'Car lifted 0.5 m', angles: cellAngles(end('lift_up')) },
    { id: 'cover_off', label: 'Cover off', angles: cellAngles(end('f_cover_off')) },
    { id: 'cover_nest', label: 'Cover in its nest', angles: cellAngles(end('f_cover_nest')) },
    { id: 'nuts_on', label: 'Sockets on the nuts', angles: cellAngles(end('f_nuts_on')) },
    { id: 'wheel_off', label: 'Wheel off', angles: cellAngles(end('f_pull')) },
    { id: 'cell_old', label: 'Old wheel in its cell', angles: cellAngles(end('f_cell_down')) },
    { id: 'cell_new', label: 'New wheel out of its cell', angles: cellAngles(end('f_new_take_up')) },
    { id: 'check_ring', label: 'At the torque check ring', angles: cellAngles(cellCheckState()) },
  ];
  for (const v of CELL_VEHICLES) {
    out.push({ id: `grip_${v.key}_front`, label: `Front wheel held: ${v.name}`, angles: cellAngles(cellGripState(v, 'front')) });
    out.push({ id: `grip_${v.key}_rear`, label: `Rear wheel held: ${v.name}`, angles: cellAngles(cellGripState(v, 'rear')) });
    if (needsSocketSwap(v.facts)) {
      const c = cellCycle(v);
      // not 'sock_out_take': the CAD's head always carries its 21 mm set, and there it would stand in the 17 mm sockets
      for (const id of ['sock_out_put_line', 'sock_out_put', 'sock_out_put_back', 'sock_out_take_line', 'sock_out_take_back']) {
        out.push({ id: `${id}_${v.key}`, label: `Socket change (${id.replace(/_/g, ' ')}): ${v.name}`,
          angles: cellAngles(c.steps.find((s) => s.id === id)!.end) });
      }
    }
  }
  for (const tier of [0, 1] as const) for (let c = 0; c < CELL_WALL.cols; c++) {
    out.push({ id: `wall_${tier}_${c}`, label: `At the wall: ${tier === 0 ? 'floor' : 'upper'} tier, column ${c + 1}`,
      angles: cellAngles(cellWallState(v0, tier, c)) });
  }
  return out;
}

export function posePresets(robot: RobotKey): PosePreset[] {
  if (robot === 'tire_cell') return cellPoses();
  return robot === 'charge_arm' ? chargePoses() : robot === 'clean_arm' ? cleanPoses() : robot === 'tire_bay' ? tirePoses() : washPoses();
}

// ── how each machine runs: its steps, read from the twin's phase tables ───

export interface CycleStep { id: string; label: string; seconds: number | null; note?: string }

const CHARGE_LABEL: Record<string, string> = {
  unstow: 'Lift clear of the stow', approach: 'Move to the port', align: 'Align with the cameras', insert: 'Push the connector in',
  latch: 'Lock the connector', charging: 'Charge', unlatch: 'Unlock the connector', extract: 'Pull the connector out',
  retract: 'Fold home',
};
const CLEAN_LABEL: Record<GenericCleanPhase, string> = {
  home: 'Home', doors_open: 'The doors open', swing_a: 'Swing over side A', lower_a: 'Turn the wand down',
  descend_a: 'Lower the mast', enter_a: 'Reach in through the door', clean_a: 'Clean side A', exit_a: 'Come out of the car',
  ascend_a: 'Raise the mast', raise_a: 'Turn the wand up', swing_b: 'Swing over side B', lower_b: 'Turn the wand down',
  descend_b: 'Lower the mast', enter_b: 'Reach in through the door', clean_b: 'Clean side B', exit_b: 'Come out of the car',
  ascend_b: 'Raise the mast', raise_b: 'Turn the wand up', return: 'Swing home', doors_close: 'The doors close',
};
const WASH_LABEL: Partial<Record<WashPhase, string>> = {
  settle: 'The car stops at the bay centre', cabin_hold: 'Hold for the cabin clean. The doors stay shut',
  soak: 'Pass 1: pre-soak', wash_1: 'Pass 2: water jets', wash_2: 'Pass 3: water jets', rinse: 'Pass 4: rinse',
  dry_1: 'Pass 5: dry', dry_2: 'Pass 6: dry. The gantry stows at the entrance',
  arms_out: 'The detail arms leave their docks', wipe_front: 'Polish the front sensors', wipe_sides: 'Polish the side cameras',
  wipe_roof: 'Polish the roof lidar', wipe_rear: 'Polish the rear sensors', arms_stow: 'The detail arms go back to their docks',
  done: 'All stowed. The light turns green',
};

export function cycleSteps(robot: RobotKey): CycleStep[] {
  if (robot === 'tire_cell') {
    return cellCycle(CELL_VEHICLES.find((v) => v.key === CELL_MODEL)!).steps.map((s) => ({ id: s.id, label: s.label, seconds: s.seconds }));
  }
  if (robot === 'tire_bay') {
    return tireCycle(TIRE_VEHICLES.find((v) => v.key === CYCLE_MODEL)!).steps.map((s) => ({ id: s.id, label: s.label, seconds: s.seconds }));
  }
  if (robot === 'charge_arm') {
    return NOMINAL_SEQUENCE.filter((p) => p !== 'stowed' && p !== 'clear').map((p) => ({
      id: p, label: CHARGE_LABEL[p] ?? p,
      seconds: p === 'charging' ? null : ARM_TIMING_DEFAULTS[p as keyof typeof ARM_TIMING_DEFAULTS],
      note: p === 'charging' ? 'as long as the charge' : undefined,
    }));
  }
  if (robot === 'clean_arm') {
    return CLEAN_CHAIN.map((p) => ({
      id: p, label: CLEAN_LABEL[p],
      seconds: p === 'clean_a' || p === 'clean_b' ? CLEAN_SIDE_NOMINAL_S : CLEAN_PHASE_S[p as keyof typeof CLEAN_PHASE_S],
      note: p === 'clean_a' || p === 'clean_b' ? 'the twin sets the time' : undefined,
    }));
  }
  return washChain(true).map((p) => ({
    id: p, label: WASH_LABEL[p] ?? p,
    seconds: isPass(p) ? PASS_NOMINAL_S[p] : p === 'cabin_hold' ? CABIN_HOLD_NOMINAL_S : WASH_PHASE_S[p as keyof typeof WASH_PHASE_S] ?? null,
    note: p === 'cabin_hold' ? 'a detail seat only. The twin sets the time' : undefined,
  }));
}

// ── the cycle, played on the CAD: the twin's own choreography over time ────


export interface ScriptStep { id: string; label: string; seconds: number; short?: boolean }
export interface CycleScript {
  steps: ScriptStep[];
  total: number;
  /** the joint values at `t` seconds into the cycle (wraps), and which step that is */
  at(t: number): { step: number; angles: Record<string, number> };
}

/** A step the twin times by the car (a charge, a clean, a vacuum) plays this long, marked "shown short". */
export const SHORT_STEP_S = 6;

function script(steps: ScriptStep[], anglesAt: (id: string, u: number) => Record<string, number>): CycleScript {
  const total = steps.reduce((a, s) => a + s.seconds, 0);
  const starts = steps.map((_, i) => steps.slice(0, i).reduce((a, s) => a + s.seconds, 0));
  return {
    steps, total,
    at(t: number) {
      const tt = ((t % total) + total) % total;
      let i = steps.length - 1;
      while (i > 0 && starts[i] > tt) i--;
      const u = steps[i].seconds > 0 ? Math.min(1, (tt - starts[i]) / steps[i].seconds) : 1;
      return { step: i, angles: anglesAt(steps[i].id, u) };
    },
  };
}

type ArmPhaseId = Parameters<typeof poseForPhase>[0];
/** The phases the arm plays at the inlet: the connector the car takes is forward through these. */
const CHARGE_AT_INLET = new Set<string>(['align', 'insert', 'latch', 'charging', 'unlatch', 'extract']);

/**
 * The charge arm's joints for one moment of a mate on a side inlet at `port` (the arm's frame), with the head's
 * CCS1 connector: the six arm joints, and the connector's plunge while the arm is at the inlet. The tab's cycle and
 * its live follow (liveFollow.chargeLiveAngles) are both this.
 */
export function chargeModelAngles(phase: ArmPhaseId, u: number, port: { x: number; y: number; z: number }): Record<string, number> {
  const normal = { x: 0, y: 0, z: -1 };
  const hk = headIK(port, normal, 'CCS1');
  const a = poseForPhase(phase, u, { port: hk.axisPort, normal }).angles;
  const out: Record<string, number> = { J1: a.j1, J2: a.j2, J3: a.j3, J4: a.j4, J5: a.j5, J6: hk.ik.j6 };
  if (CHARGE_AT_INLET.has(phase)) out[HEAD_JOINT_NAMES.CCS1] = ARM_REACH.headStrokeM;
  return out;
}

export function cycleScript(robot: RobotKey): CycleScript {
  if (robot === 'tire_cell') {
    const cyc = cellCycle(CELL_VEHICLES.find((v) => v.key === CELL_MODEL)!);
    const index = new Map(cyc.steps.map((s, i) => [s.id, i]));
    const steps = cyc.steps.map((s) => ({ id: s.id, label: s.label, seconds: s.seconds }));
    return script(steps, (id, u) => cellAngles(cyc.stateAt(index.get(id)!, u)));
  }
  if (robot === 'tire_bay') {
    const cyc = tireCycle(TIRE_VEHICLES.find((v) => v.key === CYCLE_MODEL)!);
    const index = new Map(cyc.steps.map((s, i) => [s.id, i]));
    const steps = cyc.steps.map((s) => ({ id: s.id, label: s.label, seconds: s.seconds }));
    return script(steps, (id, u) => tireAngles(cyc.stateAt(index.get(id)!, u)));
  }
  if (robot === 'charge_arm') {
    const target = { port: { x: SAMPLE_PORT.along, y: SAMPLE_PORT.height - MOUNT_HEIGHT_M, z: FLANK_STANDOFF_M }, normal: { x: 0, y: 0, z: -1 } };
    const steps = cycleSteps('charge_arm').map((s) => ({ id: s.id, label: s.label, seconds: s.seconds ?? SHORT_STEP_S, short: s.seconds == null }));
    return script(steps, (id, u) => chargeModelAngles(id as ArmPhaseId, u, target.port));
  }
  if (robot === 'clean_arm') {
    const sides = sidesFor(1);
    const steps = cycleSteps('clean_arm').map((s) => ({
      id: s.id, label: s.label, seconds: s.note ? SHORT_STEP_S * 2 : (s.seconds ?? 1), short: !!s.note,
    }));
    return script(steps, (id, u) => cleanAngles(cleanJointsAt(id as CleanPhase, u, sides)));
  }
  const steps = cycleSteps('wash_gantry').map((s) => ({
    id: s.id, label: s.label, seconds: s.note ? SHORT_STEP_S * 2 : (s.seconds ?? 1), short: !!s.note,
  }));
  return script(steps, (id, u) => washAngles(id as WashPhase, u));
}

// ── the joints, by name, for the sliders ────────────────────────────────────

export const JOINT_LABEL: Record<string, string> = {
  J1: 'J1 base yaw', J2: 'J2 shoulder pitch', J3: 'J3 elbow pitch', J4: 'J4 forearm roll', J5: 'J5 wrist pitch', J6: 'J6 tool roll',
  CA_J1: 'J1 shoulder yaw', CA_J2: 'J2 elbow yaw', CA_J3: 'J3 mast yaw', CA_Mast2: 'Mast stage 2', CA_Mast3: 'Mast stage 3',
  CA_Pitch: 'J4 wrist pitch', CA_Wand2: 'Wand tube 2', CA_Wand3: 'Wand tube 3', CA_Wand4: 'Wand tube 4', CA_Nozzle: 'J5 nozzle pitch',
  GANTRY: 'Gantry travel', SIDE_BRUSH_L: 'Left side brush', SIDE_BRUSH_R: 'Right side brush',
  TOP_BRUSH1: 'Top brush lift stage 2', TOP_BRUSH2: 'Top brush lift stage 3', TOP_BRUSH3: 'Top brush lift stage 4',
  DRYER_TOP1: 'Top air knife lift stage 2', DRYER_TOP2: 'Top air knife lift stage 3', DRYER_TOP3: 'Top air knife lift stage 4',
  DRYER_SIDE_L: 'Left air knife', DRYER_SIDE_R: 'Right air knife',
  WAND_L_DROP1: 'Left wand stage 2', WAND_L_DROP2: 'Left wand stage 3', WAND_L_DROP3: 'Left wand stage 4',
  WAND_L_REACH1: 'Left wand reach tube 1', WAND_L_REACH2: 'Left wand reach tube 2',
  WAND_R_DROP1: 'Right wand stage 2', WAND_R_DROP2: 'Right wand stage 3', WAND_R_DROP3: 'Right wand stage 4',
  WAND_R_REACH1: 'Right wand reach tube 1', WAND_R_REACH2: 'Right wand reach tube 2',
  TB_PORTAL: 'Portal travel', TB_RAM_F: 'Front ram', TB_RAM_R: 'Rear ram',
  ...Object.fromEntries((['W', 'E'] as const).flatMap((s) => {
    const side = s === 'W' ? 'West' : 'East';
    return [
      [`TB_TRACK_${s}`, `${side} arm track`], [`TB_FING_${s}`, `${side} top finger`],
      ...[1, 2, 3, 4, 5, 6].map((k) => [`TB_J${k}_${s}`, `${side} arm J${k}`]),
    ];
  })),
  ...Object.fromEntries((['W', 'E'] as const).flatMap((s) => {
    const side = s === 'W' ? 'West' : 'East';
    return [
      [`TB_TROL_${s}`, `${side} trolley`], [`TB_SLEW_${s}`, `${side} slew`], [`TB_Z_${s}`, `${side} Z-beam`],
      [`TB_TILT_${s}`, `${side} head tilt`], [`TB_GRIP_${s}`, `${side} grip slide`], [`TB_CLAMPL_${s}`, `${side} left clamp`],
      [`TB_CLAMPR_${s}`, `${side} right clamp`], [`TB_ACLU_${s}`, `${side} spindle cluster`], [`TB_COVER_${s}`, `${side} cover cups`],
      ...[1, 2, 3, 4, 5].map((k) => [`TB_PCD${k}_${s}`, `${side} spindle ${k} radius`]),
      [`TB_SWF_${s}`, `Front ${side.toLowerCase()} lift arm swing`], [`TB_RCHF_${s}`, `Front ${side.toLowerCase()} lift arm reach`],
      [`TB_SWR_${s}`, `Rear ${side.toLowerCase()} lift arm swing`], [`TB_RCHR_${s}`, `Rear ${side.toLowerCase()} lift arm reach`],
    ];
  })),
};
