import { useEffect, useMemo, useRef } from 'react';
import { twinMotionDriver } from '@/engine/TwinMotionDriver';
import { OPS_SHELL } from '@/lib/structurePlan';
import { BAY_STALL_Y } from '@/lib/sitePlan';
import { IDLE_TIRE, tireStateOf, tireVehicleForModel, tireWheelsOf, type TirePhase, type TireSession } from '@/lib/ottoTire/tireSession';
import { CYCLE_MODEL } from '@/lib/ottoTire/tireProgram';
import { cellPlace, stockCols, STOCK_COLS, type WheelPlace } from '@/lib/ottoTire/tireWheels';
import { cellHome, SIDES, type CellState, type Side } from '@/lib/ottoTire/tireCellProgram';
import { CABINETS, PLAN, TOOLS, TRACK, WALL } from '@/lib/ottoTire/tireCellSpec';
import { METRES_PER_PLAN_UNIT as M } from '@/lib/ottoChargeArm/cobotSpec';

/**
 * THE SERVICE BAYS' WHEEL MACHINES ON THE 2D PLAN (docs/OTTO-TIRE-V2-DESIGN.md).
 *
 * Seen from above, as the 3D view draws them: each side's track in the floor, its wheel wall on the partition and its
 * tool station north of the wall (fixed); and each arm where it is: its carriage on the track, the arm from the
 * carriage to the head, and the head turned to the car or to the wall. It reads the same session the 3D view draws
 * (TwinMotionDriver.tireSessionAt) and the same state (tireSession.tireStateOf), so the plan and the 3D view show the
 * machine in the same place doing the same thing. The lift is in the floor under the car and is not drawn.
 *
 * The wheels (tireWheels.ts), as the 3D view draws them: the stand-in stock in the wall's upper tier, and each wheel of
 * the job that is off its hub, on a head or in a cell. A wheel on a hub is under the car and is not drawn.
 *
 * Driven imperatively once a frame, like the wash machines: a React render a frame for two machines would be waste.
 * Clicks go through to the stalls and cars.
 */
export const TIRE_STATUS_FILL: Record<TirePhase, string> = { home: '#00e5ff', working: '#35d07f', finishing: '#ffb020' };

/** The head's length from the flange's axis to its front, drawn on the plan, metres. */
const HEAD_LEN = 0.55;
/** The bay frame's signed X for a side (west is +X). */
const sx = (side: Side): number => (side === 'W' ? 1 : -1);

/** Plan x and y for a point of the bay frame (metres, +X west, +Z north). */
export const tirePlanX = (bayX: number, X: number): number => bayX - X / M;
export const tirePlanY = (Z: number): number => BAY_STALL_Y - Z / M;

/** Where one arm's parts are on the plan: its carriage, the flange's axis, and the head's front. */
export function tireArm2D(bayX: number, side: Side, s: CellState) {
  const q = s[side];
  const X = sx(side) * q.x;
  // the head points to the drive line at slew 0 and to its wall at pi, turning through the north
  const dX = -sx(side) * Math.cos(q.slew), dZ = Math.sin(q.slew);
  return {
    carriage: { x: tirePlanX(bayX, sx(side) * TRACK.x), y: tirePlanY(q.track) },
    flange: { x: tirePlanX(bayX, X), y: tirePlanY(q.z) },
    front: { x: tirePlanX(bayX, X + dX * HEAD_LEN), y: tirePlanY(q.z + dZ * HEAD_LEN) },
  };
}

/** The most wheels the plan draws in one bay: the stock columns each side, and 3 loose wheels a side. */
export const WHEELS_2D_MAX = STOCK_COLS.length * 2 + 6;
export interface Wheel2D { x: number; y: number; deg: number; w: number; l: number; job: boolean }
const wheel2D = (bayX: number, p: WheelPlace, R: number, W: number): Wheel2D => ({
  x: tirePlanX(bayX, p.x), y: tirePlanY(p.z),
  // on the plan the outer face looks along (-nx, -nz): west and north are the smaller plan x and y
  deg: (Math.atan2(-p.nz, -p.nx) * 180) / Math.PI,
  w: W / M, l: (2 * R) / M, job: p.id !== 'stock',
});
/** Every wheel the plan draws in a bay for a session: the stand-in stock, then the job's wheels that are off their hubs. */
export function tireWheels2D(bayX: number, s: TireSession): Wheel2D[] {
  const job = tireWheelsOf(s);
  const sv = tireVehicleForModel(CYCLE_MODEL);
  const out: Wheel2D[] = [];
  for (const side of SIDES) {
    for (const col of stockCols(job ? job.job : null)) out.push(wheel2D(bayX, cellPlace(side, 1, col, sv.tyreR, sv.tyreW, 'stock'), sv.tyreR, sv.tyreW));
  }
  if (job) for (const p of job.places) if (p.on !== 'hub') out.push(wheel2D(bayX, p, job.vehicle.tyreR, job.vehicle.tyreW));
  return out;
}
/** Write a bay's wheels onto its pool of plan rectangles. */
export function paintTireWheels2D(g: SVGGElement, bayX: number, s: TireSession): void {
  const ws = tireWheels2D(bayX, s);
  g.querySelectorAll<SVGElement>('[data-part="wheel"]').forEach((el, i) => {
    const w = ws[i];
    if (!w) { el.setAttribute('visibility', 'hidden'); return; }
    el.setAttribute('visibility', 'visible');
    el.setAttribute('transform', `translate(${w.x.toFixed(3)} ${w.y.toFixed(3)}) rotate(${w.deg.toFixed(2)})`);
    el.setAttribute('x', (-w.w / 2).toFixed(3)); el.setAttribute('y', (-w.l / 2).toFixed(3));
    el.setAttribute('width', w.w.toFixed(3)); el.setAttribute('height', w.l.toFixed(3));
    el.setAttribute('fill', w.job ? '#15171b' : '#1f2228');
    el.setAttribute('stroke', w.job ? '#e8eaee' : '#6b7380');
  });
}

/** Write one bay's machine onto its plan group. */
export function paintTireCell2D(g: SVGGElement, bayX: number, s: CellState, phase: TirePhase): void {
  const q = (k: string) => g.querySelector<SVGElement>(`[data-part="${k}"]`);
  for (const side of SIDES) {
    const k = side.toLowerCase();
    const a = tireArm2D(bayX, side, s);
    const car = q(`car-${k}`), arm = q(`arm-${k}`), head = q(`head-${k}`), fl = q(`flange-${k}`);
    car?.setAttribute('y', (a.carriage.y - TRACK.carriageHalfL / M).toFixed(3));
    arm?.setAttribute('x1', a.carriage.x.toFixed(3)); arm?.setAttribute('y1', a.carriage.y.toFixed(3));
    arm?.setAttribute('x2', a.flange.x.toFixed(3)); arm?.setAttribute('y2', a.flange.y.toFixed(3));
    head?.setAttribute('x1', a.flange.x.toFixed(3)); head?.setAttribute('y1', a.flange.y.toFixed(3));
    head?.setAttribute('x2', a.front.x.toFixed(3)); head?.setAttribute('y2', a.front.y.toFixed(3));
    fl?.setAttribute('cx', a.flange.x.toFixed(3)); fl?.setAttribute('cy', a.flange.y.toFixed(3));
  }
  q('beacon')?.setAttribute('fill', TIRE_STATUS_FILL[phase]);
  g.setAttribute('data-phase', phase);
}

function TireCellBay2D({ bayId, bayX }: { bayId: string; bayX: number }) {
  const ref = useRef<SVGGElement | null>(null);
  useEffect(() => {
    let raf = 0;
    let painted: TireSession | null = null;
    const step = () => {
      const g = ref.current;
      if (g) {
        const s = twinMotionDriver.tireSessionAt(bayId) ?? IDLE_TIRE;
        paintTireCell2D(g, bayX, tireStateOf(s), s.phase);
        // the wheels move only when the session does
        if (s !== painted) { paintTireWheels2D(g, bayX, s); painted = s; }
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [bayId, bayX]);

  const home = cellHome();
  const yellow = '#f0b90b';
  const wallW = (WALL.frameX1 - PLAN.wallX0) / M;
  const toolW = (WALL.frameX1 - PLAN.toolX0) / M;
  return (
    <g ref={ref} data-tire-cell={bayId} data-phase="home">
      {SIDES.map((side) => {
        const k = side.toLowerCase();
        const sgn = sx(side);
        const tx = tirePlanX(bayX, sgn * TRACK.x);
        // a band's left edge on the plan, from |X| x0 outward to the wall's back frame (west is the smaller plan x)
        const left = (x0: number) => (sgn > 0 ? tirePlanX(bayX, WALL.frameX1) : tirePlanX(bayX, -x0));
        const a = tireArm2D(bayX, side, home);
        return (
          <g key={side}>
            {/* the track in the floor (fixed) */}
            <line x1={tx} y1={tirePlanY(TRACK.pitTo)} x2={tx} y2={tirePlanY(TRACK.pitFrom)} stroke="#8a93a3" strokeWidth={0.5} opacity={0.7} />
            {/* the wheel wall on the partition, and the tool station north of it */}
            <rect data-part={`wall-${k}`} x={left(PLAN.wallX0)} y={tirePlanY(PLAN.wallHalfZ)} width={wallW} height={2 * PLAN.wallHalfZ / M}
              fill="#2b2f37" stroke="#cfd4dc" strokeWidth={0.08} />
            <rect data-part={`tools-${k}`} x={left(PLAN.toolX0)} y={tirePlanY(TOOLS.z + PLAN.toolHalfZ)} width={toolW} height={2 * PLAN.toolHalfZ / M}
              fill="#3a3f48" stroke="#cfd4dc" strokeWidth={0.08} />
            {/* the arm: its carriage on the track, the arm to the head, the head */}
            <rect data-part={`car-${k}`} x={tx - TRACK.carriageHalfW / M} y={a.carriage.y - TRACK.carriageHalfL / M}
              width={2 * TRACK.carriageHalfW / M} height={2 * TRACK.carriageHalfL / M} fill="#3a3f48" rx={0.15} />
            <line data-part={`arm-${k}`} x1={a.carriage.x} y1={a.carriage.y} x2={a.flange.x} y2={a.flange.y}
              stroke={yellow} strokeWidth={0.5} strokeLinecap="round" />
            <line data-part={`head-${k}`} x1={a.flange.x} y1={a.flange.y} x2={a.front.x} y2={a.front.y}
              stroke="#e8eaee" strokeWidth={0.9} strokeLinecap="round" />
            <circle data-part={`flange-${k}`} cx={a.flange.x} cy={a.flange.y} r={0.3} fill="#5d6673" />
          </g>
        );
      })}
      {/* the wheels: a pool, placed once a frame's change (paintTireWheels2D) */}
      {Array.from({ length: WHEELS_2D_MAX }, (_, i) => (
        <rect key={`wheel-${i}`} data-part="wheel" visibility="hidden" rx={0.08} strokeWidth={0.06} />
      ))}
      {/* the bay's cabinet on the north wall carries the status light */}
      <circle data-part="beacon" cx={tirePlanX(bayX, CABINETS.bay.x)} cy={tirePlanY(TRACK.pitTo) - 1.6} r={0.4} fill={TIRE_STATUS_FILL.home} />
    </g>
  );
}

/** One machine per service bay. */
export function TireCells2D() {
  const bays = useMemo(() => OPS_SHELL.bays.filter((b) => b.kind === 'service'), []);
  return (
    <g aria-label="Wheel service machines" pointerEvents="none">
      {bays.map((b) => <TireCellBay2D key={b.id} bayId={b.id} bayX={b.x} />)}
    </g>
  );
}
