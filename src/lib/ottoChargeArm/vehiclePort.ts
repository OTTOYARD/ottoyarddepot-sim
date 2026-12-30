// Which vehicle is at a charger and where its charge inlet is, as the twin says it.
//
// The twin's snapshot carries, on each vehicle row, the car's model and its port profile (otto-q-core 0824:
// face, fore/aft, height, connector, body size). The renderer used to draw every inlet where its own table put it
// (chargePort.ts). This is the one place the arms read the twin's answer from. A car with no published port keeps the
// old drawing: nothing here invents one.
//
// The twin's port does not say how deep a side inlet sits inside the car's widest line; the body of the fleet model the
// car is drawn as does (fleetModels/ports.inletHalfWidthM). So this also holds which model each car is drawn as, by the
// yard's own rule (fleetModels/assign.fleetModelKeyFor on the same rows), and the ring and the plug both meet the skin.
import { headIK, solveMate, type Connector, type Mate, type MateTarget } from './mateSolver';
import type { ArmTarget } from './armMotion';
import { fleetModelKeyFor, isFleetModelKey, type FleetModelKey, type FleetModelRow } from '@/lib/fleetModels/assign';
import { fleetSpec } from '@/lib/fleetModels/fleet';
import { inletHalfWidthM } from '@/lib/fleetModels/ports';
import { portFor } from './chargePort';
import { portInArmFrame } from './depotPlacement';
import { CAR_WIDTH } from '@/engine/motion/traffic';
import { METRES_PER_PLAN_UNIT } from './cobotSpec';

/** The port object on a snapshot vehicle row (otto-q-core public.ottoq_vehicle_port_json). */
export interface TwinPort {
  profile: string;
  face: 'left' | 'right' | 'rear';
  along_m: number;
  height_m: number;
  lateral_m: number;
  connector: Connector;
  either_side: boolean;
  assumed: boolean;
  length_m: number;
  width_m: number;
}

const ports = new Map<string, TwinPort>();
const drawnAs = new Map<string, FleetModelKey>();

/** Called with each snapshot's vehicle rows. A row with no port removes that car's port; a row with no fleet model,
 *  its model. */
export function publishVehiclePorts(rows: readonly ({ id: string; port?: TwinPort | null } & FleetModelRow)[]): void {
  for (const r of rows) {
    if (r.port && typeof r.port.along_m === 'number') ports.set(r.id, r.port);
    else ports.delete(r.id);
    const k = fleetModelKeyFor(r);
    if (k) drawnAs.set(r.id, k);
    else drawnAs.delete(r.id);
  }
}

export function vehiclePort(id: string | null | undefined): TwinPort | null {
  return (id && ports.get(id)) || null;
}

/** The fleet model a car is drawn as, when it is one (Vehicle3D draws by the same rule on the same rows). */
export function vehicleDrawnAs(id: string | null | undefined): FleetModelKey | null {
  return (id && drawnAs.get(id)) || null;
}

export function clearVehiclePorts(): void { ports.clear(); drawnAs.clear(); }

/** The body a port's inlet is on: the model the car is drawn as, else the port's own profile when that is a model. */
function bodyOf(p: TwinPort, model?: FleetModelKey | null) {
  const k = model ?? (isFleetModelKey(p.profile) ? p.profile : null);
  return k ? fleetSpec(k) ?? null : null;
}

/**
 * How far a twin port's inlet face is from the car's centreline, metres: on the skin of the model the car is drawn
 * as, or at half the twin's body width for a car drawn as no model (the generic car is a box at that width).
 */
export function twinInletHalfM(p: TwinPort, model?: FleetModelKey | null): number {
  const spec = p.face === 'rear' ? null : bodyOf(p, model);
  return spec ? inletHalfWidthM(spec, Number(p.along_m), Number(p.height_m)) : Number(p.width_m) / 2;
}

export function mateTargetOf(p: TwinPort, model?: FleetModelKey | null): MateTarget {
  return {
    face: p.face, alongM: Number(p.along_m), heightM: Number(p.height_m), lateralM: Number(p.lateral_m) || 0,
    connector: p.connector, presentsEitherSide: p.either_side, lengthM: Number(p.length_m), widthM: Number(p.width_m),
    inletHalfM: p.face === 'rear' ? undefined : twinInletHalfM(p, model),
  };
}

/** The generic car's half-width, metres: the box the yard draws a car with no fleet model as. */
export const GENERIC_HALF_WIDTH_M = (CAR_WIDTH * METRES_PER_PLAN_UNIT) / 2;

/**
 * A car with no twin port keeps the old drawing (chargePort.portFor: its fore/aft and height, on the charger's flank).
 * Its inlet's depth is the skin of the model it is drawn as at that point, or the generic car's half-width.
 */
export function fallbackInletHalfM(along: number, height: number, model?: FleetModelKey | null): number {
  const spec = model ? fleetSpec(model) : undefined;
  return spec ? inletHalfWidthM(spec, along, height) : GENERIC_HALF_WIDTH_M;
}

/** The arm's target for a car with no twin port: its old inlet, on the skin of the body it is drawn as. */
export function fallbackArmTarget(vehicleId: string, oem: string | undefined, toward: 1 | -1, model?: FleetModelKey | null): ArmTarget {
  const port = portFor(vehicleId, oem);
  return {
    port: portInArmFrame(port.along, port.height, fallbackInletHalfM(port.along, port.height, model), toward),
    normal: { x: 0, y: 0, z: -1 },
  };
}

/** What a charge arm does for one car: where its base goes, what its joints are solved to, which connector works. */
export interface ArmMate {
  mate: Mate;
  /** The arm's target relative to its base at this mate: armMotion.poseFor solves the whole cycle to it. */
  target: ArmTarget;
  /** The head roll that keeps the connector upright on this approach, radians. */
  j6: number;
}

/**
 * Solve the mate for a car at a stall. `toward` is the stall's facing sign (depotPlacement.towardFor): +1 where the
 * arm stands on the car's right. `model` is the fleet model the car is drawn as (vehicleDrawnAs), whose skin the
 * inlet is on. Returns the mate even when it is refused (`mate.ok` false), so the arm can show it.
 *
 * Every charging arm asks on every frame, in both views and in the motion gate, and the answer depends on nothing else than
 * these three. It is kept: one solve for a Cybercab's rear inlet takes 9 to 28 ms (measured 2026-12-30), so two of them at the
 * chargers cost the picture more than a whole frame. The answer is shared: read it, never write into it.
 */
export function armMateFor(p: TwinPort, toward: 1 | -1, model?: FleetModelKey | null): ArmMate {
  const key = JSON.stringify([p, toward, model ?? null]);
  const known = mates.get(key);
  if (known) return known;
  const mate = solveMate(mateTargetOf(p, model), toward === 1);
  const answer: ArmMate = { mate, target: { port: mate.axisPort, normal: mate.normal }, j6: mate.ik?.j6 ?? 0 };
  // a fleet has a handful of ports; the limit is for a caller that invents one for each car
  if (mates.size >= 256) mates.clear();
  mates.set(key, answer);
  return answer;
}
const mates = new Map<string, ArmMate>();

export { headIK };
