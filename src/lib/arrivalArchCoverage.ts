// ============================================================================
// arrivalArchCoverage.ts: DOES THE ARRIVAL ARCH SEE ALL OF EVERY FLEET VEHICLE?
//
// The arch (sitePlan.ARRIVAL_ARCH, ARRIVAL_ARCH_UNITS) photographs a car as it drives
// through, so what matters is the cross-section square to the lane, as the car passes:
//   - each side, from GROUND_M up to the body's roof, by the 4 camera windows on that
//     side's leg, each with a vertical field of vFovDeg, at the side's distance from the leg;
//   - the roof, across its whole width, by the 3 windows under the beam, each with a
//     horizontal field of hFovDeg across the lane, at the roof's distance below the beam;
//   - the underbody, across the body's width, by the underbody unit's camera slot;
//   - each tire, by the tire plate at its wheel track;
//   - and the vehicle's highest point (its roof equipment) under the beam.
// Every figure takes the car LATERAL_SLOP_M off the lane's middle toward the worse side.
// The front and back are seen at an angle by the side windows as the car comes and goes;
// that is not computed here. It decides nothing. It is the instrument for the arch's layout.
// ============================================================================
import { ARRIVAL_ARCH, ARRIVAL_ARCH_UNITS } from '@/lib/sitePlan';
import { FLEET_SPECS } from '@/lib/fleetModels';
import { cabinProfile } from '@/lib/fleetModels/cabin';
import { METRES_PER_PLAN_UNIT as M } from '@/lib/ottoChargeArm/cobotSpec';

/** How far off the lane's middle a car may pass, metres. On the recorded runs every car through the arch drove on the
 *  lane's line (arrivalArch.replay.test.ts): this is margin. */
export const LATERAL_SLOP_M = 0.15;
/** The lowest point of a side that must be seen, metres over the deck: the sills. */
export const GROUND_M = 0.15;
/** The least clear air between a vehicle's highest point and the beam, metres. */
export const HEAD_MARGIN_M = 0.5;

export interface ArchCoverage {
  key: string;
  /** the side's lowest and highest points seen, metres over the deck, and the band that must be seen */
  side: { seen: [number, number]; need: [number, number]; gaps: [number, number][] };
  /** the roof's width seen across the lane, and its width, metres from the car's middle */
  roof: { seen: [number, number]; need: [number, number] };
  /** the underbody slot's width and the body's, metres */
  underbody: { slot: number; need: number };
  /** each tire's span from the car's middle and the plate's, metres */
  tire: { plate: [number, number]; tire: [number, number] };
  /** clear air from the vehicle's highest point to the beam, metres */
  headroom: number;
}

const rad = (d: number) => (d * Math.PI) / 180;

/** One vehicle's coverage, every figure at its worse side. */
export function archCoverageFor(key: string): ArchCoverage {
  const spec = FLEET_SPECS.find((s) => s.key === key);
  if (!spec) throw new Error(`arrivalArchCoverage: no fleet vehicle ${key}`);
  const a = ARRIVAL_ARCH, U = ARRIVAL_ARCH_UNITS;
  const cabin = cabinProfile(spec);
  const w = spec.dims.width;
  const roof = cabin.height;                                                     // the body's roof
  const top = Math.max(cabin.height, ...cabin.equipment.map((e) => e.y1));       // with its roof equipment
  const legFace = (a.clear / 2) * M;                                             // a leg's inner face from the lane's middle
  const headM = a.head * M;
  // ── a side: the near side is the worse one (closest to its cameras, so each sees the least of it) ──
  const L = legFace - w / 2 - LATERAL_SLOP_M;
  const half = L * Math.tan(rad(U.vFovDeg / 2));
  const bands = U.sideU.map((u) => [u * M - half, u * M + half] as [number, number]).sort((p, q) => p[0] - q[0]);
  const need: [number, number] = [GROUND_M, roof];
  const gaps: [number, number][] = [];
  let reach = need[0];
  for (const [lo, hi] of bands) {
    if (lo > reach && reach < need[1]) gaps.push([reach, Math.min(lo, need[1])]);
    reach = Math.max(reach, hi);
  }
  if (reach < need[1]) gaps.push([reach, need[1]]);
  // ── the roof, at its distance below the beam; the car off the middle by the slop ──
  const dRoof = headM - roof;
  const roofHalf = dRoof * Math.tan(rad(U.hFovDeg / 2));
  const xs = U.roofXU.map((u) => u * M - LATERAL_SLOP_M);                         // camera positions from the car's middle
  const roofSeen: [number, number] = [Math.min(...xs) - roofHalf, Math.max(...xs) + roofHalf];
  for (let i = 1; i < xs.length; i++) if (xs[i] - roofHalf > xs[i - 1] + roofHalf) roofSeen[0] = Infinity;   // a gap between windows
  // ── the underbody slot, between the legs less its inset ──
  const slot = (a.clear - 2 * U.slotInsetU) * M;
  // ── a tire: the plate's span from the lane's middle, and the tire's from the car's, off by the slop ──
  const plate: [number, number] = [(U.tireDxU - U.tireWU / 2) * M, (U.tireDxU + U.tireWU / 2) * M];
  const tc = spec.dims.track / 2, tw = spec.dims.tyreWidth / 2;
  const tire: [number, number] = [tc - tw - LATERAL_SLOP_M, tc + tw + LATERAL_SLOP_M];
  return {
    key,
    side: { seen: [bands[0][0], reach], need, gaps },
    roof: { seen: roofSeen, need: [-w / 2, w / 2] },
    underbody: { slot, need: w + 2 * LATERAL_SLOP_M },
    tire: { plate, tire },
    headroom: headM - top,
  };
}

/** Every fleet vehicle's coverage. */
export function archCoverage(): ArchCoverage[] {
  return FLEET_SPECS.map((s) => archCoverageFor(s.key));
}
