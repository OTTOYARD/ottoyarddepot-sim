// Each fleet vehicle's charge inlet as the charge arm needs it. One adapter, so the models and the arm cannot disagree.
import type { MateTarget } from '@/lib/ottoChargeArm/mateSolver';
import type { VehicleSpec } from './spec';
import { K_RAIL, makeSurface, type Surface } from './surface';

/** The lowest ring parameter a side inlet is looked for at: above the sill's turn-under, where the flank is upright. */
export const K_SILL_SAFE = 2.4;

const surfaces = new WeakMap<VehicleSpec, Surface>();
/** A spec's body surface, built once (surface.ts is pure arithmetic: no three.js). */
export function bodySurface(spec: VehicleSpec): Surface {
  let s = surfaces.get(spec);
  if (!s) { s = makeSurface(spec.curves); surfaces.set(spec, s); }
  return s;
}

export interface InletOnBody {
  /** The point on the skin, in the model's frame: metres, +X toward the nose, +Y up, +Z to the vehicle's right. */
  point: [number, number, number];
  /** The skin's outward unit normal there. */
  normal: [number, number, number];
}

const onBody = new Map<string, InletOnBody>();

/**
 * Where a side inlet meets the body: the skin at height `y`, `xr` metres back from the front bumper, on one side
 * (-1 left, +1 right). A flank is not a wall at the car's widest: it tapers toward the tail and leans in above the
 * waist, so an inlet on a rear quarter sits centimetres inside `dims.width / 2` (a Model Y's, 12.5 cm, on a panel
 * that faces 41 degrees rearward). The model builder hangs its inlet here, and so do the yard's ring and the arm's plug.
 */
export function sideInletOnBody(spec: VehicleSpec, xr: number, y: number, side: 1 | -1, s: Surface = bodySurface(spec)): InletOnBody {
  const x = Math.min(spec.dims.length, Math.max(0, xr));
  const key = `${spec.key}|${x.toFixed(4)}|${y.toFixed(4)}|${side}`;
  const hit = s === surfaces.get(spec) ? onBody.get(key) : undefined;
  if (hit) return hit;
  // Bisect the ring parameter for the height: a tall-glazed body (the Zoox) carries its inlet above its beltline.
  let lo = K_SILL_SAFE;
  let hi = K_RAIL;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (s.point(x, m, side)[1] < y) lo = m; else hi = m; }
  const out = { point: s.point(x, lo, side), normal: s.normalAt(x, lo, side) };
  if (s === surfaces.get(spec)) onBody.set(key, out);
  return out;
}

/**
 * Half the body's width where a side inlet is: the car's centreline to the inlet's face, metres. `alongM` is fore/aft
 * of the car's middle, positive toward the nose (the twin's `along_m`). A body is symmetric, so the side is not asked.
 */
export function inletHalfWidthM(spec: VehicleSpec, alongM: number, heightM: number): number {
  return Math.abs(sideInletOnBody(spec, spec.dims.length / 2 - alongM, heightM, 1).point[2]);
}

/**
 * The yaw of the skin's normal at a side inlet, in Vehicle3D's frame (nose on local +Z, the car's LEFT on local +X):
 * the turn about +Y that carries a socket authored facing +X to face out of the panel. 0 is square out of the left
 * flank, PI square out of the right; a rear-quarter panel turns it toward the tail.
 */
export function inletYawInYard(spec: VehicleSpec, alongM: number, heightM: number, flank: 'left' | 'right'): number {
  const n = sideInletOnBody(spec, spec.dims.length / 2 - alongM, heightM, flank === 'left' ? -1 : 1).normal;
  // model +Z is the car's right, so the yard's +X (left) is -n.z; the model's +X (nose) is the yard's +Z.
  // Ry(yaw) carries +X to (cos yaw, 0, -sin yaw).
  return Math.atan2(-n[0], -n[2]);
}

export function mateTarget(spec: VehicleSpec): MateTarget | null {
  const cp = spec.chargePort;
  if (!cp) return null;
  return {
    face: cp.face,
    alongM: spec.dims.length / 2 - cp.xr,
    heightM: cp.y,
    lateralM: cp.z,
    connector: cp.connector,
    presentsEitherSide: cp.presentsEitherSide,
    lengthM: spec.dims.length,
    widthM: spec.dims.width,
    inletHalfM: cp.face === 'rear' ? undefined : inletHalfWidthM(spec, spec.dims.length / 2 - cp.xr, cp.y),
  };
}

/** Which stall sides can charge a vehicle: the side its arm stands on, seen from the car. */
export function chargeableArmSides(spec: VehicleSpec): ('left' | 'right')[] {
  const cp = spec.chargePort;
  if (!cp) return [];
  if (cp.face === 'rear' || cp.presentsEitherSide) return ['left', 'right'];
  return [cp.face];
}
