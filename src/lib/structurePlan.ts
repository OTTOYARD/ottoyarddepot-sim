/**
 * STRUCTURE PLAN — where the depot's built things stand, derived from the site
 * plan so they cannot drift from where the cars drive.
 *
 * Pure geometry, no React. The 3D shells (DepotBuilding, WashBays), the charging
 * canopies and the perimeter carports all draw FROM this module, and
 * structurePlan.test.ts measures it against the routes, stalls and chargers.
 *
 * Why it exists — three defects, all the same shape (a structure placed by a
 * number typed into a renderer, never checked against the thing it must clear):
 *
 *   1. The operations building and the wash hall were SOLID boxes with a dark
 *      rectangle painted where each door should be, and the door x-positions
 *      used a formula written before toWorld negated X — so the service "doors"
 *      were drawn 60 units east of the service bays. Every car routed into a bay
 *      drove into a wall.
 *   2. The perimeter carport posts stood on the carport CENTRELINE, which is the
 *      stall centreline: the first W-column post sat exactly on stall 1's centre.
 *   3. The canopy spine columns were spaced every 19u from an arbitrary origin,
 *      and three of them landed on charger cabinets.
 *
 * Plan units throughout (1u = 0.4785 m), plan y is SOUTH-positive: a building's
 * SOUTH wall is at y1 (the forecourt entry side) and its NORTH wall at y0 (the
 * rear-apron exit side). Bays are pull-through: in the south door, out the north.
 */
import {
  ARRIVAL_ARCH, arrivalArchPedestal, BUILDING, WASH, CANOPIES, LOT, PARK_RUNS, SERVICE_BAY_XS, WASH_BAY_XS, BAY_STALL_Y, BESS_YARD, TX_YARD,
  LIGHT_POLES, LIGHT_POLE_FOOTING_R, canopyPlants, generateStallsV2, type CanopyDef, type ParkRun,
} from './sitePlan';
import { CAR_LENGTH, CAR_WIDTH } from '@/engine/motion/traffic';
import { chargerBed, chargerPad } from '@/lib/ottoChargeArm/depotPlacement';
import { METRES_PER_PLAN_UNIT } from '@/lib/ottoChargeArm/cobotSpec';
import { WASH_GANTRY, WASH_HOME_DY } from '@/lib/ottoWash/washSpec';
import {
  CABINETS as TIRE_CABINETS, FACE_AHEAD_OF_MAST as TIRE_FACE, FLOOR as TIRE_FLOOR, HEAD as TIRE_HEAD, PORTAL as TIRE_PORTAL, RACK as TIRE_RACK,
  SOCKET_RACK as TIRE_SOCKETS, TROLLEY as TIRE_TROLLEY,
} from '@/lib/ottoTire/tireSpec';

/** Axis-aligned rectangle in plan units. */
export interface Rect { x0: number; y0: number; x1: number; y1: number }

export function rectOf(r: { x: number; y: number; w: number; h: number }): Rect {
  return { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h };
}

/**
 * An ORIENTED rectangle in plan units: centre (cx, cy), half-length `hl` along plan
 * heading `th` (atan2(dy, dx), y south), half-width `hw` across it. An axis-aligned
 * Rect is the case th = 0 (boxOf).
 *
 * Why it exists: since 2026-09-28 every charger stall is ANGLED 60° to its lane, so
 * its car, its cabinet and its L2 post all lie at 60° too. An axis-aligned box round
 * a 60° car is 10.5 x 8.4u instead of 9.8 x 4.0 — it would put a phantom solid over
 * the lane beside the car and over the neighbouring stall, and every clearance test
 * that uses it would fail on nothing. Solids are measured as the shapes they are.
 */
export interface OBox { cx: number; cy: number; hl: number; hw: number; th: number }

export function boxOf(r: Rect): OBox {
  return { cx: (r.x0 + r.x1) / 2, cy: (r.y0 + r.y1) / 2, hl: (r.x1 - r.x0) / 2, hw: (r.y1 - r.y0) / 2, th: 0 };
}

/** The four corners of an oriented box, in order round it. */
export function boxCorners(b: OBox): { x: number; y: number }[] {
  const c = Math.cos(b.th), s = Math.sin(b.th);
  return [[b.hl, b.hw], [b.hl, -b.hw], [-b.hl, -b.hw], [-b.hl, b.hw]]
    .map(([a, w]) => ({ x: b.cx + a * c - w * s, y: b.cy + a * s + w * c }));
}

/** The axis-aligned bounding rectangle of an oriented box. */
export function boxAabb(b: OBox): Rect {
  const ex = Math.abs(b.hl * Math.cos(b.th)) + Math.abs(b.hw * Math.sin(b.th));
  const ey = Math.abs(b.hl * Math.sin(b.th)) + Math.abs(b.hw * Math.cos(b.th));
  return { x0: b.cx - ex, x1: b.cx + ex, y0: b.cy - ey, y1: b.cy + ey };
}

/** Grow (or, negative, shrink) an oriented box by `d` on every side. */
export function inflateBox(b: OBox, d: number): OBox {
  return { ...b, hl: b.hl + d, hw: b.hw + d };
}

/**
 * The separation between two oriented boxes along their four candidate axes (the
 * separating-axis theorem for rectangles): > 0 is the clear gap on the best axis,
 * <= 0 means they overlap by at least that much on every axis.
 */
export function boxGap(a: OBox, b: OBox): number {
  let best = -Infinity;
  for (const th of [a.th, a.th + Math.PI / 2, b.th, b.th + Math.PI / 2]) {
    const ax = Math.cos(th), ay = Math.sin(th);
    const ra = Math.abs(a.hl * Math.cos(a.th - th)) + Math.abs(a.hw * Math.sin(a.th - th));
    const rb = Math.abs(b.hl * Math.cos(b.th - th)) + Math.abs(b.hw * Math.sin(b.th - th));
    const d = Math.abs((b.cx - a.cx) * ax + (b.cy - a.cy) * ay);
    best = Math.max(best, d - ra - rb);
  }
  return best;
}

/** Do two oriented boxes overlap by more than `eps` (touching is not overlapping)? */
export function boxesOverlap(a: OBox, b: OBox, eps = 1e-6): boolean {
  return boxGap(a, b) < -eps;
}

// ═══════════════════════════════════════════════════════════════ BUILDINGS ═══

/** Clear door opening width: 11u = 5.26 m (17.3 ft), a common fleet-bay door.
 *  10u (15.7 ft) was measured too tight: on the busy_day capture a car squaring up
 *  to wash bay 2 from the forecourt put its front corner 0.18u into the wall run
 *  beside the opening (structureClearance.replay.test.ts). */
export const DOOR_WIDTH = 11;
/** Service doors clear 4.12 m (13.5 ft) — room for a sensor pod and a lift. */
export const SERVICE_DOOR_HEIGHT = 8.6;
/** Wash doors clear 3.73 m (12.2 ft). */
export const WASH_DOOR_HEIGHT = 7.8;
/** Exterior wall thickness: 0.6u = 0.29 m insulated metal panel on girts. */
export const WALL_T = 0.6;
/** Interior partition thickness. */
export const PARTITION_T = 0.4;
/** Minimum daylight between a car body and a door jamb, per side (0.72 m). */
export const MIN_JAMB_CLEARANCE = 1.5;

export interface DoorDef {
  /** plan x of the opening's centreline (== the bay's drive line) */
  x: number;
  width: number;
  height: number;
  bayId: string;
  kind: 'service' | 'wash';
}

export interface ShellDef {
  id: 'ops' | 'wash';
  footprint: Rect;
  /** top of parapet, plan units */
  height: number;
  /** the roof deck sits this far below the parapet top */
  parapet: number;
  wallT: number;
  /** cut IDENTICALLY into the south (entry) and north (exit) walls */
  doors: DoorDef[];
  /** interior partition walls, full depth, at these plan x */
  partitions: number[];
  /** enclosed office block (ops only) — everything west of the first partition */
  office?: Rect;
  /** each bay's interior span between its bounding walls/partitions */
  bays: { id: string; kind: 'service' | 'wash'; x: number; x0: number; x1: number }[];
}

const BAY_PITCH = 18;

function bayShell(
  id: 'ops' | 'wash',
  r: { x: number; y: number; w: number; h: number },
  xs: readonly number[],
  kind: 'service' | 'wash',
  height: number,
  doorHeight: number,
  withOffice: boolean,
): ShellDef {
  const footprint = rectOf(r);
  const mids = xs.slice(1).map((x, i) => (x + xs[i]) / 2);
  const officeWall = withOffice ? xs[0] - BAY_PITCH / 2 : null;
  const partitions = officeWall != null ? [officeWall, ...mids] : mids;
  const prefix = kind === 'service' ? 'SVC' : 'WASH';
  const bays = xs.map((x, i) => {
    const left = i === 0 ? (officeWall ?? footprint.x0 + WALL_T) : mids[i - 1];
    const right = i === xs.length - 1 ? footprint.x1 - WALL_T : mids[i];
    return { id: `${prefix}-${String(i + 1).padStart(2, '0')}`, kind, x, x0: left, x1: right };
  });
  return {
    id,
    footprint,
    height,
    parapet: 0.9,
    wallT: WALL_T,
    doors: xs.map((x, i) => ({
      x, width: DOOR_WIDTH, height: doorHeight, bayId: bays[i].id, kind,
    })),
    partitions,
    office: officeWall != null
      ? { x0: footprint.x0, y0: footprint.y0, x1: officeWall, y1: footprint.y1 }
      : undefined,
    bays,
  };
}

/** Operations building: two-storey ops centre (west) + 2 pull-through service bays (east). */
export const OPS_SHELL: ShellDef = bayShell('ops', BUILDING, SERVICE_BAY_XS, 'service', 13, SERVICE_DOOR_HEIGHT, true);
/** Wash hall: 3 pull-through wash bays. */
export const WASH_SHELL: ShellDef = bayShell('wash', WASH, WASH_BAY_XS, 'wash', 10, WASH_DOOR_HEIGHT, false);
export const SHELLS: ShellDef[] = [OPS_SHELL, WASH_SHELL];

/** [x0, x1] of a door's clear opening along its wall. */
export function doorSpan(d: DoorDef): [number, number] {
  return [d.x - d.width / 2, d.x + d.width / 2];
}

/**
 * The SOLID runs of a south or north wall: the footprint's x-range with every
 * door opening removed. Full-height wall is drawn on these; a lintel spans each
 * opening above the door head.
 */
export function solidWallRuns(s: ShellDef): [number, number][] {
  const spans = s.doors.map(doorSpan).sort((a, b) => a[0] - b[0]);
  const runs: [number, number][] = [];
  let x = s.footprint.x0;
  for (const [a, b] of spans) {
    if (a > x) runs.push([x, a]);
    x = Math.max(x, b);
  }
  if (x < s.footprint.x1) runs.push([x, s.footprint.x1]);
  return runs;
}

/** Every rectangle a car body must never overlap, for one shell (plan units). */
export function shellSolids(s: ShellDef): { kind: string; r: Rect }[] {
  const f = s.footprint;
  const out: { kind: string; r: Rect }[] = [];
  for (const [a, b] of solidWallRuns(s)) {
    out.push({ kind: `${s.id}:south-wall`, r: { x0: a, x1: b, y0: f.y1 - s.wallT, y1: f.y1 } });
    out.push({ kind: `${s.id}:north-wall`, r: { x0: a, x1: b, y0: f.y0, y1: f.y0 + s.wallT } });
  }
  out.push({ kind: `${s.id}:west-wall`, r: { x0: f.x0, x1: f.x0 + s.wallT, y0: f.y0, y1: f.y1 } });
  out.push({ kind: `${s.id}:east-wall`, r: { x0: f.x1 - s.wallT, x1: f.x1, y0: f.y0, y1: f.y1 } });
  for (const px of s.partitions) {
    out.push({ kind: `${s.id}:partition`, r: { x0: px - PARTITION_T / 2, x1: px + PARTITION_T / 2, y0: f.y0, y1: f.y1 } });
  }
  if (s.office) out.push({ kind: `${s.id}:office`, r: s.office });
  return out;
}

// ─── bay equipment, placed off the drive line so the car passes between it ───

// Service bays: OTTO-TIRE (lib/ottoTire/tireSpec.ts, Chase 2026-11-17) replaced the two-post lift and the casework against
// the west partition. Its lift is in the floor, flush, and everything that stands up is outboard of the door opening.

/**
 * One service bay's OTTO-TIRE, as plan rectangles: each floor rail, each leg of the portal at its park (where it waits for
 * a car) with its end truck and, on the west leg, its drive cabinet; each robot's head hanging there at its park (raised,
 * turned to the drive line: a car leaving north passes between the 2 heads); each side's NEW and OLD wheel racks, cable
 * channel, socket rack and cover nest (on the portal's leg); the floor chain's trough, the 2 safety scanners and the south
 * emergency stop; and the bay cabinet and the lift's power unit against the north wall. The portal's beam is not one: it
 * stands 3.10 m up, over every car. The machine's bay frame (metres, +X west, +Z north, origin at
 * the bay's lift mark) maps to the plan as x = bay.x - X / U, y = BAY_STALL_Y - Z / U. The yard draws the machine from
 * its CAD (TireBay.tsx); robotics/cadYard.test.ts holds it inside these.
 */
export function tireBaySolids(s: ShellDef, bayX: number): { kind: string; r: Rect }[] {
  const U = METRES_PER_PLAN_UNIT;
  const rect = (side: 1 | -1, x0: number, x1: number, z0: number, z1: number): Rect => {
    const xa = bayX - side * x0 / U, xb = bayX - side * x1 / U, ya = BAY_STALL_Y - z0 / U, yb = BAY_STALL_Y - z1 / U;
    return { x0: Math.min(xa, xb), x1: Math.max(xa, xb), y0: Math.min(ya, yb), y1: Math.max(ya, yb) };
  };
  const P = TIRE_PORTAL, R = TIRE_RACK, F = TIRE_FLOOR;
  const out: { kind: string; r: Rect }[] = [];
  for (const side of [1, -1] as const) {
    const w = side > 0 ? 'west' : 'east';
    out.push({ kind: `tire-rail-${w}`, r: rect(side, P.railX - F.railFootW / 2, P.railX + F.railFootW / 2, P.railFrom, P.railTo) });
    out.push({ kind: `tire-portal-leg-${w}`, r: rect(side, P.railX - F.portalLeg.halfX, P.railX + F.portalLeg.halfX, P.park - F.portalLeg.zBack, P.park + F.portalLeg.zFront) });
    out.push({ kind: `tire-cable-channel-${w}`, r: rect(side, F.cableChannel.x0, F.cableChannel.x1, -F.cableChannel.halfZ, F.cableChannel.halfZ) });
    // the head at its park: its rollers' tips toward the drive line, its drive box behind the mast, its width along the bay
    out.push({ kind: `tire-robot-parked-${w}`, r: rect(side, TIRE_TROLLEY.park - (TIRE_FACE + TIRE_HEAD.rollerL - TIRE_HEAD.rollerBack) - F.headMargin,
      TIRE_TROLLEY.park + TIRE_HEAD.backFromMast + F.headMargin, P.park - TIRE_HEAD.halfWidth - F.headMargin, P.park + TIRE_HEAD.halfWidth + F.headMargin) });
    for (const [name, zs] of [['new', R.newZ], ['old', R.oldZ]] as const) {
      out.push({ kind: `tire-rack-${name}-${w}`, r: rect(side, R.frameX0, R.frameX1, Math.min(...zs) - F.rackHalfZ, Math.max(...zs) + F.rackHalfZ) });
    }
    out.push({ kind: `tire-socket-rack-${w}`, r: rect(side, F.socketRack.x0, F.socketRack.x1, TIRE_SOCKETS.z - F.socketRack.halfZ, TIRE_SOCKETS.z + F.socketRack.halfZ) });
    out.push({ kind: `tire-cover-nest-${w}`, r: rect(side, F.coverNest.x0, F.coverNest.x1, P.park - F.coverNest.halfZ, P.park + F.coverNest.halfZ) });
  }
  // the floor chain's trough beside the west rail, the 2 safety scanners and the south emergency stop's post
  out.push({ kind: 'tire-floor-chain', r: rect(1, F.floorChain.x0, F.floorChain.x1, F.floorChain.z0, F.floorChain.z1) });
  F.scanners.forEach((c, i) => out.push({ kind: `tire-scanner-${i + 1}`, r: rect(c.x > 0 ? 1 : -1, Math.abs(c.x) - F.scannerHalf,
    Math.abs(c.x) + F.scannerHalf, c.z - F.scannerHalf, c.z + F.scannerHalf) }));
  out.push({ kind: 'tire-estop-post', r: rect(1, F.estopPost.x - F.estopPost.half, F.estopPost.x + F.estopPost.half,
    F.estopPost.z - F.estopPost.half, F.estopPost.z + F.estopPost.half) });
  // the bay cabinet and the lift's power unit stand on the north wall's inner face, on the west half
  const north = (BAY_STALL_Y - (s.footprint.y0 + s.wallT)) * U;
  for (const [kind, c] of [['tire-bay-cabinet', TIRE_CABINETS.bay], ['tire-power-unit', TIRE_CABINETS.hpu]] as const) {
    out.push({ kind, r: rect(1, c.x - c.w / 2, c.x + c.w / 2, north - c.d, north) });
  }
  return out;
}

// Wash bays: ONE rollover gantry per bay on two floor rails (lib/ottoWash/washSpec.ts, Chase
// 2026-10-20: "the machine moves back and forth over it several times"). It moves only while a
// car stands parked under it, and a car may not move until it is home (engine/motion/washGate.ts),
// so the solids a moving car can meet are the machine AT HOME, retracted, plus its rails.
export function bayEquipmentSolids(s: ShellDef): { kind: string; r: Rect }[] {
  const out: { kind: string; r: Rect }[] = [];
  const sq = (kind: string, x: number, y: number, size: number) =>
    out.push({ kind, r: { x0: x - size / 2, x1: x + size / 2, y0: y - size / 2, y1: y + size / 2 } });
  for (const b of s.bays) {
    if (b.kind === 'service') {
      out.push(...tireBaySolids(s, b.x));
      continue;
    }
    const G = WASH_GANTRY;
    const home = BAY_STALL_Y + WASH_HOME_DY;
    for (const side of [-1, 1]) {
      // the trolley and leg, the air knife and the arch's upright at home; the docked detail arm
      out.push({ kind: 'wash-gantry-leg', r: {
        x0: b.x + side * G.legX - G.trolley.w / 2, x1: b.x + side * G.legX + G.trolley.w / 2,
        y0: home + G.leg.dy - G.trolley.d / 2, y1: home + G.leg.dy + G.trolley.d / 2 } });
      // the detail arm docked at the exit end of its track: its carriage, and the arm folded north of it
      sq('wash-detail-arm', b.x + side * G.detail.trackX, BAY_STALL_Y + G.detail.dockDy - 0.6, 1.9);
      const kx = b.x + side * (G.dryer.side.retractX + G.dryer.side.w / 2);
      out.push({ kind: 'wash-air-knife', r: {
        x0: kx - G.dryer.side.w / 2, x1: kx + G.dryer.side.w / 2,
        y0: home + G.dryer.dy - G.dryer.side.d / 2, y1: home + G.dryer.dy + G.dryer.side.d / 2 } });
      sq('wash-arch', b.x + side * G.arch.x, home + G.arch.dy, 2 * G.arch.r + 0.14);
      // the rail and its plinth, the length of the bay's travel
      out.push({ kind: 'wash-rail', r: {
        x0: b.x + side * G.legX - 0.7, x1: b.x + side * G.legX + 0.7,
        y0: BAY_STALL_Y + G.rail.from, y1: BAY_STALL_Y + G.rail.to } });
    }
  }
  return out;
}

// ════════════════════════════════════════════════════════ CHARGING CANOPIES ═══

/** Spine column size (square HSS), plan units: 1.2u = 0.57 m. */
export const CANOPY_COLUMN = 1.2;
/** Longest bay between spine columns (along the spine). 17u = 8.1 m. */
export const CANOPY_MAX_SPAN = 17;
/** Keep-out between a column face and a charger cabinet (0.48 m). */
const CABINET_CLEAR = 1.0;
/** How far a spine column must stand from any parked car's body. The spine is
 *  where two columns of angled noses meet (1.53u either side of it at the closest),
 *  so this is a daylight gap, not a walkway: enough that no column stands touching
 *  a bumper. */
const HEAD_CLEAR = 0.3;
/** Keep-out between a column's steel and an OTTO-CHARGE ARM's rail bed. The column stands on a concrete plinth 0.4 u
 *  wider than the steel on every side (SolarCanopy.tsx), and the bed's foot plates and its carriage run at floor
 *  level: 0.7 u leaves 0.3 u (0.14 m) between the plinth and the bed (armColumnClearance.test.ts measures the
 *  parts themselves). */
const BED_CLEAR = 0.7;

export interface CabinetFootprint {
  stallId: string;
  /** the cabinet and its pad, as the oriented box it is */
  box: OBox;
  /** its axis-aligned bounds, for coarse filtering only */
  r: Rect;
  dc: boolean;
}

/**
 * Charger footprints (body plus pad), exactly as ChargingField pours them
 * (depotPlacement.chargerPad): the body plus 0.4u on the side facing the car and
 * 0.3u along it, its wide face along the car, turned with the car.
 *   - DCFC: on the car's charge-port flank, CABINET_BACKSET_PU behind the
 *     OTTO-CHARGE ARM's base, abeam the car's centre — and since 2026-09-30 the
 *     arm's riser and the bridge into the cabinet stand on the same pad, so the
 *     solid runs from behind the cabinet to just past the arm (one unit);
 *   - L2: beside the car's front quarter on the same flank.
 */
export function cabinetFootprints(stalls = generateStallsV2()): CabinetFootprint[] {
  const out: CabinetFootprint[] = [];
  for (const s of stalls) {
    if (s.type !== 'dcfc' && s.type !== 'l2') continue;
    const dc = s.type === 'dcfc';
    const p = chargerPad(s.type, s.position.x, s.position.y, s.position.angle);
    const box: OBox = { cx: p.cx, cy: p.cy, hl: p.hl, hw: p.hw, th: p.th };
    out.push({ stallId: s.id, dc, box, r: boxAabb(box) });
  }
  return out;
}

/**
 * The OTTO-CHARGE ARM's rail bed at every fast-charger stall (depotPlacement.chargerBed): a low strip of beams, rails
 * and a moving carriage beside the car. A car may not drive over it.
 */
export function armBedFootprints(stalls = generateStallsV2()): { stallId: string; box: OBox; r: Rect }[] {
  const out: { stallId: string; box: OBox; r: Rect }[] = [];
  for (const s of stalls) {
    if (s.type !== 'dcfc') continue;
    const p = chargerBed(s.position.x, s.position.y, s.position.angle);
    const box: OBox = { cx: p.cx, cy: p.cy, hl: p.hl, hw: p.hw, th: p.th };
    out.push({ stallId: s.id, box, r: boxAabb(box) });
  }
  return out;
}

/**
 * Spine column positions (plan y) for one canopy: the fewest columns that keep
 * every span <= CANOPY_MAX_SPAN, stand within 3u of each roof end, clear every
 * charger cabinet by CABINET_CLEAR, every charge arm's rail bed by BED_CLEAR, and clear every parked car's body by
 * HEAD_CLEAR (parkedBox — the car as it lies, at its angle). Deterministic.
 */
export function canopyColumnYs(c: CanopyDef, cabinets = cabinetFootprints(), stalls = generateStallsV2()): number[] {
  const half = CANOPY_COLUMN / 2;
  const reach = half + CABINET_CLEAR + 8;
  const nearCabs = cabinets.filter((k) => Math.abs(k.box.cx - c.cx) < reach);
  const nearCars = stalls
    .filter((s) => Math.abs(s.position.x - c.cx) <= c.w / 2 + 2)
    .map((s) => parkedBox(s.position));
  const nearBeds = armBedFootprints(stalls).filter((k) => Math.abs(k.box.cx - c.cx) < reach + 8);
  const feasible = (y: number) => {
    const col: OBox = { cx: c.cx, cy: y, hl: half, hw: half, th: 0 };
    return nearCabs.every((k) => boxGap(col, k.box) >= CABINET_CLEAR)
      && nearBeds.every((k) => boxGap(col, k.box) >= BED_CLEAR)
      && nearCars.every((b) => boxGap(col, b) >= HEAD_CLEAR);
  };
  const step = 0.25;
  // a column may stand as close as 1u to a roof end (its cap plate is 0.6u)
  const lo = c.y + 1.0, hi = c.y + c.h - 1.0;
  const cands: number[] = [];
  for (let y = lo; y <= hi + 1e-9; y += step) if (feasible(y)) cands.push(Math.round(y * 100) / 100);
  if (!cands.length) return [];
  // first column: the feasible y nearest the north roof end
  const cols = [cands[0]];
  for (;;) {
    const prev = cols[cols.length - 1];
    // the south end is within one span: finish on the feasible y nearest it
    const endCands = cands.filter((y) => y > prev + 2 && y <= prev + CANOPY_MAX_SPAN);
    if (!endCands.length) break;
    const last = endCands[endCands.length - 1];
    if (hi - last <= 4) { cols.push(last); break; }
    // otherwise step as far as one span allows
    cols.push(last);
  }
  return cols;
}

export function canopyColumnSolids(): { kind: string; r: Rect }[] {
  const cabs = cabinetFootprints();
  const half = CANOPY_COLUMN / 2;
  return CANOPIES.flatMap((c) =>
    canopyColumnYs(c, cabs).map((y) => ({
      kind: `canopy-${c.id}-column`,
      r: { x0: c.cx - half, x1: c.cx + half, y0: y - half, y1: y + half },
    })));
}

// ══════════════════════════════════════════════════════════ CHARGING HALLS ═══
//
// Chase, 2026-11-30: "making the charging canopies wider and incorporating some type of covering/walls so that the
// robotics and chargers and stalls are protected somewhat from weather ... some type of metal building, almost like
// large storage units, where garage doors can be lifted automatically when a vehicle arrives for its service."
// Each canopy is a hall: 4 walls set out past its roof edges (hallRect), and in each side wall one door for each stall, where the
// stall's own axis crosses the wall (the car turns in along that axis and backs out along it). No wall stands between
// stalls (docs/CHARGE-HALL.md: the 3.89 m between 2 cars already hold the charger, its arm and the clean arm's mast).
// Only the WALLS are solids here: a door is an opening a car drives through. The twin owns each door's state.

/** A hall wall's thickness: an insulated metal panel on girts, 0.4u = 0.19 m. */
export const HALL_WALL_T = 0.4;
/** How far a hall's side walls stand outside its canopy's roof edge: 2.5u = 1.20 m. A west-column stall's arm rail
 *  bed runs 0.9u past the roof edge, so a wall ON the edge would stand in it (structurePlan.hall.test). */
export const HALL_SIDE_SETOUT = 2.5;
/** How far a hall's end walls stand outside its canopy's roof edge: 2.0u = 0.96 m. The first stall's charger
 *  cabinet reaches 0.5u past the north edge. */
export const HALL_END_SETOUT = 2.0;
/** A stall door's clear width: 4.2 m. A car that turns in from the lane sweeps 2.68 m of the wall line
 *  (docs/CHARGE-HALL.md), and MIN_JAMB_CLEARANCE each side of that is 4.12 m. */
export const HALL_DOOR_WIDTH = 4.2 / METRES_PER_PLAN_UNIT;
/** The door's centre leads the stall's axis by this much along the wall, the way the lane's traffic moves: a car
 *  still turning as it crosses the wall line sweeps more of the wall on that side (0.4u = 0.19 m). */
export const HALL_DOOR_LEAD = 0.4;
/** A stall door's clear height: 3.0 m. The tallest fleet vehicle carries its roof lidar at 2.04 m. */
export const HALL_DOOR_HEIGHT = 3.0 / METRES_PER_PLAN_UNIT;

/** A hall's footprint, to its walls' outer faces: its canopy's roof edge and the set-out on each side. */
export function hallRect(c: CanopyDef): Rect {
  return { x0: c.x - HALL_SIDE_SETOUT, x1: c.x + c.w + HALL_SIDE_SETOUT, y0: c.y - HALL_END_SETOUT, y1: c.y + c.h + HALL_END_SETOUT };
}

export interface HallDoor {
  canopy: CanopyDef['id'];
  stallId: string;
  /** the wall it is in: the hall's west or east side */
  side: 'W' | 'E';
  /** the wall's outer face (plan x), and the opening's span along it (plan y) */
  x: number; y0: number; y1: number;
}

/** Each charger stall's door: in its hall's side wall, where the stall's axis crosses the wall. */
export function hallDoors(stalls = generateStallsV2()): HallDoor[] {
  const out: HallDoor[] = [];
  for (const c of CANOPIES) {
    const h = hallRect(c);
    for (const s of stalls) {
      if (s.type !== 'dcfc' && s.type !== 'l2') continue;
      const p = s.position;
      if (p.x < c.x || p.x > c.x + c.w || p.y < c.y || p.y > c.y + c.h) continue;
      const side: 'W' | 'E' = p.x < c.cx ? 'W' : 'E';
      const xw = side === 'W' ? h.x0 : h.x1;
      // the stall's axis: its bearing (0 = N, 90 = E; plan y is south-positive)
      const b = (p.angle * Math.PI) / 180;
      const sx = Math.sin(b), sy = -Math.cos(b);
      if (Math.abs(sx) < 0.2) continue;                  // an axis along the wall crosses no door (the legacy row)
      // the axis as a car drives it INTO the hall: its part along the wall is the way the lane's traffic moves
      const into = (side === 'W' ? 1 : -1) * Math.sign(sx);
      const yc = p.y + ((xw - p.x) / sx) * sy + Math.sign(into * sy) * HALL_DOOR_LEAD;
      out.push({ canopy: c.id, stallId: s.id, side, x: xw, y0: yc - HALL_DOOR_WIDTH / 2, y1: yc + HALL_DOOR_WIDTH / 2 });
    }
  }
  return out;
}

/** The solid runs of one hall side wall (plan y spans): the wall's length with every door opening removed. */
export function hallWallRuns(c: CanopyDef, side: 'W' | 'E', doors = hallDoors()): [number, number][] {
  const h = hallRect(c);
  const spans = doors.filter((d) => d.canopy === c.id && d.side === side).map((d) => [d.y0, d.y1] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  const runs: [number, number][] = [];
  let y = h.y0;
  for (const [a, b] of spans) {
    if (a > y) runs.push([y, Math.min(a, h.y1)]);
    y = Math.max(y, b);
  }
  if (y < h.y1) runs.push([y, h.y1]);
  return runs.filter(([a, b]) => b - a >= 1.0);            // a pier under 1u (0.48 m) is not built: the doors are one opening
}

/** Every hall's walls: the 2 end walls whole, the 2 side walls between their doors. */
export function hallWallSolids(): { kind: string; r: Rect }[] {
  const doors = hallDoors();
  const T = HALL_WALL_T;
  return CANOPIES.flatMap((c) => {
    const h = hallRect(c);
    return [
      { kind: `hall-${c.id}-north-wall`, r: { x0: h.x0, x1: h.x1, y0: h.y0, y1: h.y0 + T } },
      { kind: `hall-${c.id}-south-wall`, r: { x0: h.x0, x1: h.x1, y0: h.y1 - T, y1: h.y1 } },
      ...hallWallRuns(c, 'W', doors).map(([a, b]) => ({ kind: `hall-${c.id}-west-wall`, r: { x0: h.x0, x1: h.x0 + T, y0: a, y1: b } })),
      ...hallWallRuns(c, 'E', doors).map(([a, b]) => ({ kind: `hall-${c.id}-east-wall`, r: { x0: h.x1 - T, x1: h.x1, y0: a, y1: b } })),
    ];
  });
}

// ── the row-end scanners ──
//
// docs/ROBOT-VISION.md section 2: a stall's guard is its own charger's floor scanner (its car's charger side) and the
// NEXT stall's scanner (its car's far side). The stall at the end of each column has no next stall on its far side, so
// it gets a scanner of its own there: 6 at the 30-post build. Approved by Chase 2026-11-22; mounting left to me
// 2026-11-30. It stands INSIDE the hall on a short post, where the next stall's charger would stand. A west column's
// end car is 8.33 m from its end wall, past the scanner's 4.0 m protective field, so that wall cannot carry it. An
// east column's is 2.59 m from its wall, which could; all 6 stand on posts so they are one design, 1.62 m from their car.

/** The post's half side: a 0.29 m square post, 0.9 m tall (drawn by ChargeHall). */
export const ROW_END_POST_HALF = 0.3;

export interface RowEndScanner {
  canopy: CanopyDef['id'];
  /** the stall whose far side it watches */
  stallId: string;
  /** the post's centre (plan) */
  x: number; y: number;
}

/** One scanner for each fast-charger column's end stall, on that stall's far side from its own charger. */
export function rowEndScanners(stalls = generateStallsV2()): RowEndScanner[] {
  const out: RowEndScanner[] = [];
  for (const c of CANOPIES) {
    for (const west of [true, false]) {
      const col = stalls
        .filter((q) => q.type === 'dcfc' && q.position.x > c.x && q.position.x < c.x + c.w && q.position.y > c.y && q.position.y < c.y + c.h
          && (q.position.x < c.cx) === west)
        .sort((a, b) => a.position.y - b.position.y);
      if (col.length < 2) continue;
      const pitch = col[1].position.y - col[0].position.y;
      // which way a stall's own charger stands from its car, along the column
      const p0 = col[0].position;
      const chargerNorth = chargerPad('dcfc', p0.x, p0.y, p0.angle).cy < p0.y;
      const end = chargerNorth ? col[col.length - 1] : col[0];
      const e = end.position;
      // where the next stall's charger would stand, one pitch past the end stall
      const pad = chargerPad('dcfc', e.x, e.y + (chargerNorth ? pitch : -pitch), e.angle);
      out.push({ canopy: c.id, stallId: end.id, x: pad.cx, y: pad.cy });
    }
  }
  return out;
}

/** One scanner on the back of each charger cabinet whose back faces the next car in its column: that car's far side.
 *  docs/ROBOT-VISION.md section 2, CORRECTED 2026-11-30: the next stall's riser scanner cannot see a car's far side.
 *  It faces its own car, and its own cabinet stands between it and the far side (canopyGuard.ts measures it). 24 at the
 *  30-post build: each column's 5 cabinets less the one whose back faces the end wall. */
export function cabinetBackScanners(stalls = generateStallsV2()): RowEndScanner[] {
  const out: RowEndScanner[] = [];
  const dc = stalls.filter((q) => q.type === 'dcfc');
  for (const c of CANOPIES) {
    for (const west of [true, false]) {
      const col = dc
        .filter((q) => q.position.x > c.x && q.position.x < c.x + c.w && q.position.y > c.y && q.position.y < c.y + c.h
          && (q.position.x < c.cx) === west)
        .sort((a, b) => a.position.y - b.position.y);
      if (col.length < 2) continue;
      const p0 = col[0].position;
      const chargerNorth = chargerPad('dcfc', p0.x, p0.y, p0.angle).cy < p0.y;
      // a cabinet's back faces the car one pitch beyond it, on its charger's side
      const backed = chargerNorth ? col.slice(1) : col.slice(0, -1);
      for (const s of backed) {
        const e = s.position;
        const pad = chargerPad('dcfc', e.x, e.y, e.angle);
        const f = { x: pad.cx - e.x, y: pad.cy - e.y };
        const n = Math.hypot(f.x, f.y);
        const reach = (pad.cx - e.x) * (f.x / n) + (pad.cy - e.y) * (f.y / n) + pad.hw + 0.1;   // just off the back face
        out.push({ canopy: c.id, stallId: s.id, x: e.x + (f.x / n) * reach, y: e.y + (f.y / n) * reach });
      }
    }
  }
  return out;
}

/** Each row-end scanner's post, as a solid no car may touch. */
export function rowEndScannerSolids(): { kind: string; r: Rect }[] {
  const h = ROW_END_POST_HALF;
  return rowEndScanners().map((q) => ({ kind: `hall-${q.canopy}-row-end-scanner`, r: { x0: q.x - h, x1: q.x + h, y0: q.y - h, y1: q.y + h } }));
}

// ═══════════════════════════════════════════════════════ PERIMETER CARPORTS ═══

/** Carport column size (square HSS): 0.8u = 0.38 m. */
export const CARPORT_COLUMN = 0.8;

export interface CarportFrame {
  runId: string;
  /** column centres, plan */
  columns: { x: number; y: number }[];
  /** the axis the cantilever beams run along: 'x' for the W/E runs, 'y' for S runs */
  beamAxis: 'x' | 'y';
  /** plan coordinate of the column line, and of the cantilevered (aisle) roof edge */
  columnLine: number;
  tipLine: number;
  roof: Rect;
}

/** Stall centres of a run, in order. */
function runStalls(run: ParkRun): { x: number; y: number }[] {
  return Array.from({ length: run.n }, (_, i) => ({ x: run.x0 + i * run.dx, y: run.y0 + i * run.dy }));
}

/**
 * Cantilever carports: one row of columns along the stall HEADS (the fence
 * side), beams cantilevering over the cars toward the drive aisle. Where the
 * fence leaves no room behind the car heads (the E run), the columns stand in
 * the gaps BETWEEN stalls instead. Either way no column is inside a stall.
 */
export function carportFrames(): CarportFrame[] {
  const frames: CarportFrame[] = [];
  const halfL = CAR_LENGTH / 2;
  for (const run of PARK_RUNS) {
    if (!run.carport) continue;
    const roof = rectOf(run.carport);
    const stalls = runStalls(run);
    const alongY = run.dx === 0; // W/E columns stack along y; cars lie along x
    const cols: { x: number; y: number }[] = [];
    let columnLine: number, tipLine: number;
    if (alongY) {
      const headIsWest = run.x0 < 150;
      const carHead = headIsWest ? run.x0 - halfL : run.x0 + halfL;
      const behind = headIsWest ? carHead - roof.x0 : roof.x1 - carHead; // room behind the heads
      if (behind >= CARPORT_COLUMN + 0.8) {
        columnLine = headIsWest ? carHead - 0.5 - CARPORT_COLUMN / 2 : carHead + 0.5 + CARPORT_COLUMN / 2;
        for (let y = roof.y0 + 3; y <= roof.y1 - 3 + 1e-9; y += 17) cols.push({ x: columnLine, y });
      } else {
        // E run: in the stall gaps, near the heads, every third gap
        columnLine = headIsWest ? carHead + 1.2 : carHead - 1.2;
        for (let i = 1; i < stalls.length; i += 3) cols.push({ x: columnLine, y: (stalls[i - 1].y + stalls[i].y) / 2 });
      }
      tipLine = headIsWest ? roof.x1 : roof.x0;
      frames.push({ runId: run.id, columns: cols, beamAxis: 'x', columnLine, tipLine, roof });
    } else {
      // S runs: cars lie along y, heads to the SOUTH (the fence)
      const carHead = run.y0 + halfL;
      columnLine = carHead + 0.5 + CARPORT_COLUMN / 2;
      for (let x = roof.x0 + 3; x <= roof.x1 - 3 + 1e-9; x += 17) cols.push({ x, y: columnLine });
      tipLine = roof.y0;
      frames.push({ runId: run.id, columns: cols, beamAxis: 'y', columnLine, tipLine, roof });
    }
  }
  return frames;
}

export function carportColumnSolids(): { kind: string; r: Rect }[] {
  const h = CARPORT_COLUMN / 2;
  return carportFrames().flatMap((f) => f.columns.map((c) => ({
    kind: `carport-${f.runId}-column`, r: { x0: c.x - h, x1: c.x + h, y0: c.y - h, y1: c.y + h },
  })));
}

/** Bollards guarding each bay door's outer corners, front (forecourt) and rear (apron). */
export const BOLLARD_RADIUS = 0.42;
export function bayBollards(): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  for (const s of SHELLS) {
    for (const d of s.doors) {
      const off = d.width / 2 + 1.5;
      for (const side of [-1, 1]) {
        pts.push({ x: d.x + side * off, y: s.footprint.y1 + 1.5 });
        pts.push({ x: d.x + side * off, y: s.footprint.y0 - 1.5 });
      }
    }
  }
  return pts;
}

/**
 * The OTTOYARD entrance sign wall: a low monument wall carrying the logo, standing
 * OUTSIDE the south fence on the road frontage, centred on the lot between the two
 * gates (the same x-centre as the seed's SIGN-OTTOYARD-FRONT).
 *
 * Why it lives here: it used to be a number typed into DepotGround
 * (`INGRESS.x - 178, z -88`), written for the pre-flip toWorld. After toWorld
 * negated X that put it at plan (128, 198) — INSIDE the S2 staging row, across
 * stalls S2-2..S2-5 (NASH-STG-S013..S016), cars parked either side of it. It was
 * not a structure solid, so no clearance test could see it (founder, 2026-10-01:
 * "a signage section that completely cuts off a few of the parking spaces").
 *
 * Plan y: the fence is at LOT.y + LOT.h (206); the perimeter curb overhangs it by
 * 0.8u and the public road's asphalt starts at 208.5 (DepotGround: z -105 +/- 6.5).
 * The wall stands on the grass strip between the two. No car is routed there: the
 * arrival queue forms east of the IN gate (x >= 206) and egress leaves through the
 * OUT gate at x 100, both 30u+ from this wall.
 */
export const SIGN_WALL = {
  cx: LOT.x + LOT.w / 2,          // 150: mid-frontage, between the gates
  cy: LOT.y + LOT.h + 1.5,        // 207.5: 0.1u off the curb edge, 0.4u off the road edge
  w: 24, d: 1.2, h: 4.6,          // no taller than the fence, so it hides nothing the fence does not
} as const;

export function signWallRect(): Rect {
  const { cx, cy, w, d } = SIGN_WALL;
  return { x0: cx - w / 2, x1: cx + w / 2, y0: cy - d / 2, y1: cy + d / 2 };
}

/** A built solid: its exact oriented shape, and its axis-aligned bounds. */
/** The two fenced electrical yards: the battery yard and the transformer yard behind the office. */
export function electricalYardSolids(): { kind: string; r: Rect }[] {
  return [
    { kind: 'battery-yard', r: rectOf(BESS_YARD) },
    { kind: 'transformer-yard', r: rectOf(TX_YARD) },
  ];
}

/** Each fast-charger canopy's plant at grade (sitePlan.CANOPY_PLANT): its board and its vacuum producer. */
export function canopyPlantSolids(): { kind: string; r: Rect }[] {
  return canopyPlants().flatMap((p) => [
    { kind: `canopy-${p.canopy}-board`, r: { x0: p.board.x0, x1: p.board.x1, y0: p.board.y0, y1: p.board.y1 } },
    { kind: `canopy-${p.canopy}-vacuum`, r: { x0: p.vacuum.x0, x1: p.vacuum.x1, y0: p.vacuum.y0, y1: p.vacuum.y1 } },
  ]);
}

/** The arrival inspection arch's 2 legs (sitePlan.ARRIVAL_ARCH) and its pedestal (sitePlan.arrivalArchPedestal). Its
 *  units in the road are flush, so not solids. */
export function arrivalArchSolids(): { kind: string; r: Rect }[] {
  const a = ARRIVAL_ARCH;
  const y0 = a.cy - a.depth / 2, y1 = a.cy + a.depth / 2;
  const p = arrivalArchPedestal();
  return [
    { kind: 'arrival-arch-leg-west', r: { x0: a.cx - a.clear / 2 - a.leg, x1: a.cx - a.clear / 2, y0, y1 } },
    { kind: 'arrival-arch-leg-east', r: { x0: a.cx + a.clear / 2, x1: a.cx + a.clear / 2 + a.leg, y0, y1 } },
    { kind: 'arrival-arch-pedestal', r: { x0: p.x0, x1: p.x1, y0: p.y0, y1: p.y1 } },
  ];
}

/** Each site light pole's footing (sitePlan.LIGHT_POLES): the square that holds its round pier, LIGHT-01 to LIGHT-11
 *  in the seed's order. */
export function lightPoleSolids(): { kind: string; r: Rect }[] {
  const f = LIGHT_POLE_FOOTING_R;
  return LIGHT_POLES.map((p, i) => ({
    kind: `light-pole-${String(i + 1).padStart(2, '0')}`,
    r: { x0: p.x - f, x1: p.x + f, y0: p.y - f, y1: p.y + f },
  }));
}

export interface Solid { kind: string; r: Rect; box: OBox }

const solid = (kind: string, r: Rect): Solid => ({ kind, r, box: boxOf(r) });

/** Every built solid a car must never overlap. */
export function allStructureSolids(): Solid[] {
  return [
    ...SHELLS.flatMap(shellSolids).map((k) => solid(k.kind, k.r)),
    ...SHELLS.flatMap(bayEquipmentSolids).map((k) => solid(k.kind, k.r)),
    ...canopyColumnSolids().map((k) => solid(k.kind, k.r)),
    ...carportColumnSolids().map((k) => solid(k.kind, k.r)),
    ...bayBollards().map((p) => solid('bay-bollard', {
      x0: p.x - BOLLARD_RADIUS, x1: p.x + BOLLARD_RADIUS, y0: p.y - BOLLARD_RADIUS, y1: p.y + BOLLARD_RADIUS,
    })),
    // Charger cabinets on their pads: the one piece of street furniture a car
    // pulls right up beside. In the set so the clearance replay drives every
    // recorded car against them, and so a widened corner has to clear them. They
    // stand at their stall's 60°, so they are the one solid that is not square.
    ...cabinetFootprints().map((k) => ({ kind: k.dc ? 'dcfc-cabinet' : 'l2-cabinet', r: k.r, box: k.box })),
    ...armBedFootprints().map((k) => ({ kind: 'dcfc-arm-bed', r: k.r, box: k.box })),
    // The entrance sign wall, outside the fence. In the set so that if it is ever
    // moved back over a stall or a road, the stall and clearance tests say so.
    solid('sign-wall', signWallRect()),
    // The electrical ground, fence to fence (founder, 2026-11-11: no vehicle travels there). Whole yards, not each
    // unit: a car inside the fence is already wrong, whatever it has or has not touched.
    ...electricalYardSolids().map((k) => solid(k.kind, k.r)),
    // Each fast-charger canopy's board and vacuum producer, under its south end (2026-11-16).
    ...canopyPlantSolids().map((k) => solid(k.kind, k.r)),
    // Each charging hall's walls (2026-11-30). Their doors are openings: a car drives through one.
    ...hallWallSolids().map((k) => solid(k.kind, k.r)),
    // Each fast-charger column's row-end scanner post, inside its hall (2026-11-30).
    ...rowEndScannerSolids().map((k) => solid(k.kind, k.r)),
    // The arrival inspection arch's legs, over the inbound lane, and its pedestal (2026-12-01).
    ...arrivalArchSolids().map((k) => solid(k.kind, k.r)),
    // The light poles' concrete footings (2026-12-04). Until they were solids no test drove a car against them, and
    // the replays' cars passed through three of the eleven, the three on the west strip.
    ...lightPoleSolids().map((k) => solid(k.kind, k.r)),
  ];
}

// ═════════════════════════════════════════════════════════════ BODY TESTS ═══

/**
 * The body of a car parked at a stall, as it lies: CAR_LENGTH (9.8u) along the
 * stall's axis, CAR_WIDTH (4.0u) across. The stall's angle is a compass bearing (0 = N, 90 = E); a box is the
 * same shape end for end, so an axis is all that matters here — a staging stall's
 * 90/270 lies east-west, a charger's 60/300 lies at 60° to its lane.
 */
export function parkedBox(p: { x: number; y: number; angle: number }): OBox {
  return { cx: p.x, cy: p.y, hl: CAR_LENGTH / 2, hw: CAR_WIDTH / 2, th: ((p.angle - 90) * Math.PI) / 180 };
}

export function rectsOverlap(a: Rect, b: Rect, eps = 1e-6): boolean {
  return a.x0 < b.x1 - eps && b.x0 < a.x1 - eps && a.y0 < b.y1 - eps && b.y0 < a.y1 - eps;
}

/**
 * Does an ORIENTED car body (centre, heading θ in the plan frame, 9.8 x 4.0)
 * overlap an oriented box? Separating-axis test on the 4 candidate axes.
 * `shrink` trims the body per side (a tolerance for sampling noise); a negative
 * shrink grows it (a clearance margin). Touching is not overlapping.
 */
export function bodyHitsBox(pose: { x: number; y: number; heading: number }, b: OBox, shrink = 0): boolean {
  const body: OBox = { cx: pose.x, cy: pose.y, hl: CAR_LENGTH / 2 - shrink, hw: CAR_WIDTH / 2 - shrink, th: pose.heading };
  return boxGap(body, b) < 0;
}

/** bodyHitsBox for an axis-aligned rectangle. */
export function bodyHitsRect(pose: { x: number; y: number; heading: number }, r: Rect, shrink = 0): boolean {
  return bodyHitsBox(pose, boxOf(r), shrink);
}
