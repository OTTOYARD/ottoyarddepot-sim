// ============================================================================
// canopyGuard.ts: WHAT EACH CHARGING HALL'S SAFETY SCANNERS CAN SEE.
//
// docs/ROBOT-VISION.md section 2: a person beside a car must stop the robots that work
// on that side of it. The charge arm works the car's charger side; the clean arm works
// both sides. So each side of each car needs a safety scanner that sees it.
//
// This measures, per fast-charger stall, how much of each side a scanner sees: 9 points
// 0.3 m out from the car's flank, nose to tail, each seen when a straight line from a
// scanner reaches it inside that scanner's field (275 degrees, PROTECTIVE_RANGE_M) and
// crosses no cabinet, canopy column, canopy plant, hall wall or parked car.
//
// The scanners it knows:
//   - riser: on each OTTO-CHARGE ARM's riser, at knee height, facing its own car
//     (CAD part CHG-SCN). It stands at the car-side face of the charger's pad.
//   - row_end: one at each fast-charger column's end stall, on that stall's far side
//     (structurePlan.rowEndScanners).
//   - cabinet_back: on the back of each charger cabinet whose back faces the next car in its
//     column, at knee height, facing that car's far side (structurePlan.cabinetBackScanners).
//     Added 2026-11-30 when this instrument showed no riser scanner can see a far side.
//
// It decides nothing. It is the instrument for the guard design, not a safety function.
// ============================================================================
import { CANOPIES, generateStallsV2 } from '@/lib/sitePlan';

type StallV2 = ReturnType<typeof generateStallsV2>[number];
import { portFlank } from '@/lib/ottoChargeArm/depotPlacement';
import {
  boxGap, boxOf, cabinetBackScanners, cabinetFootprints, canopyColumnSolids, canopyPlantSolids, hallWallSolids, parkedBox, rowEndScanners,
  type OBox,
} from '@/lib/structurePlan';
import { CAR_LENGTH, CAR_WIDTH } from '@/engine/motion/traffic';
import { METRES_PER_PLAN_UNIT as M } from '@/lib/ottoChargeArm/cobotSpec';

/** The scanner's field: 275 degrees, centred on the way it faces. */
export const SCANNER_FIELD_DEG = 275;
/** Its protective field's reach, the longer variant (docs/ROBOT-VISION.md, the supplier's datasheet): 5.5 m. */
export const PROTECTIVE_RANGE_M = 5.5;
/** How far out from a car's flank a person's legs are taken to stand: 0.3 m. */
export const LEGS_OUT_M = 0.3;
/** Points along each side, nose to tail. */
export const SIDE_SAMPLES = 9;

export interface GuardScanner {
  id: string;
  kind: 'riser' | 'row_end' | 'cabinet_back';
  canopy: string;
  /** the stall it belongs to (its charger's stall, or the end stall it guards) */
  stallId: string;
  x: number; y: number;
  /** the way it faces, a plan unit vector */
  fx: number; fy: number;
}

export interface SideCover {
  /** how many of SIDE_SAMPLES points some scanner sees */
  seen: number;
  /** the scanners that see at least one point */
  by: string[];
  /** how many points each of those scanners sees */
  each: Record<string, number>;
}

export interface StallCover {
  stallId: string;
  canopy: string;
  /** the side the car's charger stands on (the charge arm works it) */
  chargerSide: SideCover;
  /** the other side (only the clean arm works it) */
  farSide: SideCover;
}

const canopyOf = (s: StallV2) => CANOPIES.find((c) => s.position.x > c.x && s.position.x < c.x + c.w && s.position.y > c.y && s.position.y < c.y + c.h);

/** Every safety scanner the halls have. */
export interface GuardOpts {
  /** leave out the cabinet-back scanners: the design as approved on 2026-11-22 */
  withoutCabinetBacks?: boolean;
  /** move each cabinet-back scanner this far along its car (metres, + toward the nose). The CAD hangs it 0.31 m off the
   *  cabinet's middle, beside its right wiring duct; the twin measures it at the middle, and a test holds both. */
  cabinetBackAlongM?: number;
}

export function guardScanners(stalls = generateStallsV2(), opts: GuardOpts = {}): GuardScanner[] {
  const dc = stalls.filter((s) => s.type === 'dcfc');
  const cabs = cabinetFootprints(dc);
  const out: GuardScanner[] = [];
  for (const s of dc) {
    const c = canopyOf(s);
    if (!c) continue;
    const f = portFlank(s.position.x, s.position.angle);
    const pad = cabs.find((k) => k.stallId === s.id)!.box;
    // the pad's car-side face, along the flank direction from the car's centre
    const face = (pad.cx - s.position.x) * f.x + (pad.cy - s.position.y) * f.y - pad.hw;
    const d = face - 0.1;
    out.push({ id: `riser-${s.id}`, kind: 'riser', canopy: c.id, stallId: s.id, x: s.position.x + f.x * d, y: s.position.y + f.y * d, fx: -f.x, fy: -f.y });
  }
  if (!opts.withoutCabinetBacks) {
    for (const q of cabinetBackScanners(stalls)) {
      const s = dc.find((t) => t.id === q.stallId)!;
      const f = portFlank(s.position.x, s.position.angle);
      const b = (s.position.angle * Math.PI) / 180;
      const along = (opts.cabinetBackAlongM ?? 0) / M;
      out.push({ id: `cabinet-back-${q.stallId}`, kind: 'cabinet_back', canopy: q.canopy, stallId: q.stallId,
                 x: q.x + Math.sin(b) * along, y: q.y - Math.cos(b) * along, fx: f.x, fy: f.y });
    }
  }
  for (const q of rowEndScanners(stalls)) {
    const s = dc.find((t) => t.id === q.stallId)!;
    const dx = s.position.x - q.x, dy = s.position.y - q.y, n = Math.hypot(dx, dy);
    out.push({ id: `row-end-${q.stallId}`, kind: 'row_end', canopy: q.canopy, stallId: q.stallId, x: q.x, y: q.y, fx: dx / n, fy: dy / n });
  }
  return out;
}

/** What each fast-charger stall's 2 sides are seen by. */
export function guardCoverage(stalls = generateStallsV2(), opts: GuardOpts = {}): StallCover[] {
  const dc = stalls.filter((s) => s.type === 'dcfc');
  const scanners = guardScanners(stalls, opts);
  const blockers: { id: string; box: OBox }[] = [
    ...cabinetFootprints(dc).map((k) => ({ id: `cabinet-${k.stallId}`, box: k.box })),
    ...[...canopyColumnSolids(), ...canopyPlantSolids(), ...hallWallSolids()].map((k) => ({ id: k.kind, box: boxOf(k.r) })),
    ...dc.map((s) => ({ id: `car-${s.id}`, box: parkedBox(s.position) })),
  ];
  const range = PROTECTIVE_RANGE_M / M;
  const halfField = ((SCANNER_FIELD_DEG / 2) * Math.PI) / 180;
  const sees = (q: GuardScanner, px: number, py: number): boolean => {
    const dx = px - q.x, dy = py - q.y, len = Math.hypot(dx, dy);
    if (len > range) return false;
    if (Math.acos(Math.max(-1, Math.min(1, (dx * q.fx + dy * q.fy) / len))) > halfField) return false;
    const start = 0.15;                                   // the line leaves the scanner's window
    const run = len - start;
    const mid = (start + run / 2) / len;
    const ray: OBox = { cx: q.x + dx * mid, cy: q.y + dy * mid, hl: run / 2, hw: 0.02, th: Math.atan2(dy, dx) };
    return !blockers.some((b) => boxGap(ray, b.box) < 0);
  };
  return dc.flatMap((s) => {
    const c = canopyOf(s);
    if (!c) return [];
    const f = portFlank(s.position.x, s.position.angle);
    const b = (s.position.angle * Math.PI) / 180;
    const ax = { x: Math.sin(b), y: -Math.cos(b) };
    const own = scanners.filter((q) => q.canopy === c.id);
    const side = (sign: 1 | -1): SideCover => {
      const each: Record<string, number> = {};
      let seen = 0;
      for (let i = 0; i < SIDE_SAMPLES; i++) {
        const t = (i / (SIDE_SAMPLES - 1) - 0.5) * (CAR_LENGTH - 1);
        const out = CAR_WIDTH / 2 + LEGS_OUT_M / M;
        const px = s.position.x + ax.x * t + sign * f.x * out, py = s.position.y + ax.y * t + sign * f.y * out;
        const hit = own.filter((q) => sees(q, px, py));
        if (hit.length) seen++;
        for (const q of hit) each[q.id] = (each[q.id] ?? 0) + 1;
      }
      return { seen, by: Object.keys(each).sort(), each };
    };
    return [{ stallId: s.id, canopy: c.id, chargerSide: side(1), farSide: side(-1) }];
  });
}

// ─────────────────────────────────────────────────── the canopy safety controller ───

export type GuardedRobot = 'charge_arm' | 'clean_arm';

/** One scanner's assigned field: the one side of one car it guards. */
export interface GuardField {
  scannerId: string;
  stallId: string;
  side: 'charger' | 'far';
  /** how many of SIDE_SAMPLES points of that side this scanner sees */
  seen: number;
  /** the robots a person in this field stops: on the charger side the charge arm and the clean arm, on the far side
   *  the clean arm (the charge arm does not work there) */
  stops: GuardedRobot[];
  /** the scanner is wired to another stall's cabinet, so its stop must cross to this stall through the canopy's board */
  crossesCabinets: boolean;
}

/**
 * THE CANOPY SAFETY CONTROLLER's field map (docs/ROBOT-VISION.md section 2). Each car's charger side is guarded by its
 * own riser scanner. Its far side is guarded by the cabinet-back or row-end scanner that sees most of it, in its own
 * column. A cabinet-back scanner hangs on the next stall's cabinet, so its stop crosses cabinets: that is why the stops
 * meet in one controller in the canopy's board and not in each cabinet's own safety controller.
 * It decides nothing in the twin. It is what the controller is configured with, and what the tests hold.
 */
export function canopySafetyFields(stalls = generateStallsV2()): GuardField[] {
  const scanners = new Map(guardScanners(stalls).map((q) => [q.id, q]));
  const dc = stalls.filter((s) => s.type === 'dcfc');
  const out: GuardField[] = [];
  for (const c of guardCoverage(stalls)) {
    const s = dc.find((t) => t.id === c.stallId)!;
    const cv = CANOPIES.find((k) => k.id === c.canopy)!;
    const riser = `riser-${c.stallId}`;
    out.push({ scannerId: riser, stallId: c.stallId, side: 'charger', seen: c.chargerSide.each[riser] ?? 0,
               stops: ['charge_arm', 'clean_arm'], crossesCabinets: false });
    const west = s.position.x < cv.cx;
    const best = Object.entries(c.farSide.each)
      .filter(([id]) => {
        const q = scanners.get(id)!;
        return q.kind !== 'riser' && (q.x < cv.cx) === west;
      })
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    if (!best) continue;
    const q = scanners.get(best[0])!;
    out.push({ scannerId: q.id, stallId: c.stallId, side: 'far', seen: best[1], stops: ['clean_arm'],
               crossesCabinets: q.kind === 'cabinet_back' && q.stallId !== c.stallId });
  }
  return out;
}
