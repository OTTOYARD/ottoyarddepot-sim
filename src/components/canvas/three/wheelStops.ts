import { chargerStallFrame } from '@/lib/sitePlan';
import type { StallState } from '@/store/depotStore';
import { FLEET_SPECS } from '@/lib/fleetModels/fleet';
import { CAR_LENGTH_M, WHEEL_ALONG_FRACTION, WHEEL_RADIUS_M } from '@/lib/ottoChargeArm/vehicleEnvelope';
import { METRES_PER_PLAN_UNIT } from '@/lib/ottoChargeArm/cobotSpec';

/**
 * WHEEL STOPS — where each parking stall's concrete stop sits and which way it lies.
 *
 * A wheel stop is the bumper a tyre rolls up against, so it lies ACROSS the stall:
 * long axis square to the car's own axis, parallel to the line at the stall's head.
 * Every staging stop (the perimeter runs and the temp block) used to be drawn turned
 * 90 degrees, lying ALONG the car, parallel to the stall lines: the founder's "they
 * need to be perpendicular so they act as a stopping bumper" (2026-10-04). The angled
 * charger stalls were already right and are unchanged.
 *
 * WHERE ALONG THE CAR (Chase, 2026-12-03): "The front tires of all vehicles used to pass
 * through them, instead of stopping against or just before them." They did. Every stop
 * stood 3.4u from the parked car's centre, and its 0.7u depth ran 3.05..3.75u: under the
 * front axle of every car the yard draws, whose front tyres reach 3.69..4.18u at axle height.
 * A parked car stands at its stall's position whatever its model (the charge arm mates at the
 * model's inlet from that pose, so a car is never moved to suit its stop), so one stop per
 * stall must clear the farthest-reaching tyre. It stands where that tyre meets the stop's top
 * edge, which is how a tyre rests against a real stop, plus WHEEL_STOP_TYRE_GAP. Every other
 * car stops a little short of it (wheelStops.test.ts prints each one's gap).
 *
 * Kept out of the React component so the orientation and the setback are pinned by a test
 * (wheelStops.test.ts) rather than by eye.
 */

/** The stop's box in render units: long axis (box local +X), height, depth along the car. */
export const WHEEL_STOP_SIZE = { length: 4.6, height: 0.45, depth: 0.7 } as const;

/** The box's centre above the deck (SiteDetails draws it there): its top stands WHEEL_STOP_TOP proud of the deck. */
export const WHEEL_STOP_LIFT = 0.1;
/** The stop's top edge above the deck: 0.325u, 0.156 m. A tyre resting against the stop touches it here. */
export const WHEEL_STOP_TOP = WHEEL_STOP_LIFT + WHEEL_STOP_SIZE.height / 2;

/** A front tyre, in plan units: its axle's distance ahead of the car's centre, and its radius. */
export interface FrontTyre { key: string; axle: number; radius: number }

const U = 1 / METRES_PER_PLAN_UNIT;
/**
 * The front tyre of every car the yard draws: the generic car (vehicleEnvelope) and each fleet model (its spec: the
 * model's origin is the middle of its length, and its front axle stands dims.frontAxle behind the nose).
 */
export const FRONT_TYRES: readonly FrontTyre[] = [
  { key: 'generic', axle: CAR_LENGTH_M * WHEEL_ALONG_FRACTION * U, radius: WHEEL_RADIUS_M * U },
  ...FLEET_SPECS.map((v) => ({ key: v.key, axle: (v.dims.length / 2 - v.dims.frontAxle) * U, radius: v.dims.tyreRadius * U })),
];

/** How far ahead of the car's centre a front tyre meets a stop whose top edge stands `top` above the deck. */
export function tyreContactReach(t: FrontTyre, top: number = WHEEL_STOP_TOP): number {
  const h = Math.min(top, t.radius);
  return t.axle + Math.sqrt(t.radius ** 2 - (t.radius - h) ** 2);
}

/** Room left between the farthest-reaching tyre and its stop: 0.02u (1 cm), so the two never share a face. */
export const WHEEL_STOP_TYRE_GAP = 0.02;

/** Distance from the car's centre to the stop's near face, along the car's axis. */
export const WHEEL_STOP_NEAR = Math.max(...FRONT_TYRES.map((t) => tyreContactReach(t))) + WHEEL_STOP_TYRE_GAP;

/** Distance from the car's centre to the stop's centre, along the car's axis. */
export const WHEEL_STOP_SETBACK = WHEEL_STOP_NEAR + WHEEL_STOP_SIZE.depth / 2;

/** Parking stalls get a stop; wash and service bays are pull-through and do not. */
export const hasWheelStop = (s: Pick<StallState, 'type'>): boolean =>
  s.type === 'staging' || s.type === 'l2' || s.type === 'dcfc';

export interface WheelStopPose {
  /** Plan position of the stop's centre. */
  x: number;
  y: number;
  /** World yaw (radians about +Y) for a box whose long axis is its local +X. */
  rotY: number;
}

export function wheelStopPose(s: Pick<StallState, 'type' | 'position'>): WheelStopPose {
  const a = s.position.angle;
  const { heading, fwd } = chargerStallFrame(a);
  // The box's local +X must lie along the car's lateral: plan (-sin h, cos h), which is
  // world (sin h, -cos h). Ry(r) sends +X to (cos r, 0, -sin r), so r = pi/2 - h. This
  // holds for every stall, angled or square.
  const rotY = Math.PI / 2 - heading;
  const nose = ahead(s, fwd);
  return { x: s.position.x + nose.x * WHEEL_STOP_SETBACK, y: s.position.y + nose.y * WHEEL_STOP_SETBACK, rotY };
}

/**
 * The way the parked car's nose points, as a plan unit vector. A charger stall's car points along its stall's own axis
 * (chargerStallFrame). A staging car noses away from the aisle it comes off, so its stop is at the stall head, the end
 * away from that aisle (TwinMotionDriver.parkedHeading decides the same; wheelStops.test.ts binds the two).
 */
function ahead(s: Pick<StallState, 'type' | 'position'>, fwd: { x: number; y: number }): { x: number; y: number } {
  if (s.type === 'l2' || s.type === 'dcfc') return fwd;
  const a = s.position.angle;
  if (a === 270) return { x: -1, y: 0 };
  if (a === 90) return { x: s.position.x < 150 ? -1 : 1, y: 0 };
  return { x: 0, y: s.position.y < 110 ? -1 : 1 };
}
