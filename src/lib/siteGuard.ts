// ============================================================================
// siteGuard — THE CANOPY SAFETY CONTROLLER: where it stands, what it is joined to, and how far each of its cables runs.
//
// Parked item C (otto-q-core BUILD_QUEUE.md, 2026-12-03; Chase, 2026-12-04: "okay just start. Idenfify all gaps and
// proceed"). canopyGuard.canopySafetyFields says which scanner guards which side of which car and which robots a person
// there stops. A person beside a car must stop the robots that work on that side of it, and 24 of the 60 fields cross
// from one stall's charger to the next stall's clean arm. This file puts the controller that joins them in the site
// model, as siteArch.ts did for the arch, so every stop has a cable to run in and a length.
//
// WHAT IT IS (ASSUMPTION: a class, not a model; the maker's sheet sets it): one safety controller in each fast-charger
// canopy's board (sitePlan.CANOPY_PLANT), rated SIL 3 to IEC 61508 and PL e to ISO 13849-1, 24 V DC from the board.
//   - To each charger cabinet's own safety controller (the charge arm CAD's CHG-CSF) it has one SAFETY LINK (CHG-SLK in
//     the charge arm's cable schedule): an industrial, shielded Cat 6A cable carrying a functional safety profile over
//     Ethernet. Such profiles are defined by IEC 61784-3 (consolidated edition 4.1, 2024-04) and use the black-channel
//     approach of IEC 61508: the cable and the switches are not safety parts, the safety layer in each end is
//     (https://webstore.iec.ch/en/publication/61165, read 2026-12-04;
//      https://knowledge.bsigroup.com/products/industrial-communication-networks-profiles-functional-safety-fieldbuses-general-rules-and-profile-definitions-2,
//      read 2026-12-04). The cabinet sends up the state of its riser scanner, its cabinet-back scanner and its emergency
//     stop; nothing comes down that stops a charge arm, because no scanner but its own riser scanner stops one.
//   - To each OTTO-CLEAN ARM it has one STOP CABLE (CLN-SST in the clean arm's schedule): 2 safe output channels,
//     hard-wired, to the safety relay in the arm's supply enclosure (the clean arm CAD's CLN-ENC). A relay takes wired
//     channels, not a safety profile. It runs beside the arm's own network cable, from the board up the canopy's last
//     spine column and along the tray (siteCanopy.ts).
//   - To each ROW-END SCANNER (structurePlan.rowEndScanners) it has one SCANNER CABLE: the scanner's 2 output channels,
//     from its post, in a conduit under the slab to the spine and along the spine to the board. A row-end scanner stands
//     on a post, not on a cabinet, so the board is the nearest safety controller.
//
// THE ROUTES (ASSUMPTION: the site's electrical design sets them; these are the shortest square ones the plan allows):
//   a safety link     the board's middle, under the slab to the spine, along the spine to the cabinet's line, across to
//                     the cabinet's middle (the board's feed already runs under the slab along the spine: siteCanopy.ts)
//   a stop cable      the arm's network route (siteCanopy.armRuns): the board, the ladder, the tray, the drop
//   a scanner cable   the post, across to the spine, along the spine to the board's line, across to the board's middle
// A cable is bought by its route x 1.03 (its lie) + its 2 ends: 1.0 m to the controller's terminal in the board, and
// 1.5 m up through the cabinet's plinth and gland plate to CHG-CSF, 0.5 m up the post to the scanner (ASSUMPTION).
// A twisted-pair channel may be at most 90 m of fixed cable (ANSI/TIA-568-B, sourced in siteFeeders.ts): every safety
// link is held under it by siteGuard.test.ts.
//
// It decides nothing in the twin. It is what the controller is wired and configured with, and what the tests hold.
// ============================================================================
import { CANOPIES, canopyPlants, generateStallsV2, type CanopyPlant } from './sitePlan';
import { cabinetFootprints, rowEndScanners } from './structurePlan';
import { canopySafetyFields, type GuardField, type GuardedRobot } from './canopyGuard';
import { ARM_CABLE_ALLOWANCE, armRuns } from './siteCanopy';

const M = 0.4785;                                       // metres per plan unit (sitePlan's yardstick)

type Pt = { x: number; y: number };
const pathLength = (pts: Pt[]): number =>
  pts.slice(1).reduce((s, p, i) => s + Math.abs(p.x - pts[i].x) + Math.abs(p.y - pts[i].y), 0);
const mid = (a: number, b: number) => (a + b) / 2;

/** The controller, as a class (ASSUMPTION: see the header). */
export const CANOPY_SAFETY_CONTROLLER = {
  sil: 3,
  pl: 'e',
  volts: 24,
  /** its draw from the board's 24 V supply, W (ASSUMPTION) */
  watts: 30,
  /** the safety links its network interface can hold (ASSUMPTION: a class with room for a canopy of 10 cabinets) */
  linksMax: 16,
  /** its safe outputs and safe inputs, channels (ASSUMPTION: a base unit with one expansion module of each) */
  safeOutputs: 24,
  safeInputs: 8,
} as const;

/** What each of its cables is bought by beyond its route x lie (ASSUMPTION: see the header). */
export const GUARD_CABLE_ALLOWANCE = { lie: 1.03, boardTailM: 1.0, cabinetTailM: 1.5, postTailM: 0.5 } as const;
/** A twisted-pair channel's fixed cable, at most (ANSI/TIA-568-B, sourced in siteFeeders.ts). */
export const CHANNEL_FIXED_M = 90;

export interface SafetyController {
  canopy: CanopyPlant['canopy'];
  /** its place: the middle of its canopy's board, plan units */
  at: Pt;
  /** what it is joined to */
  links: number;
  armStops: number;
  rowEnds: number;
  /** the channels it uses: 2 safe outputs for each arm, 2 safe inputs for each row-end scanner */
  safeOutputsUsed: number;
  safeInputsUsed: number;
}

export interface SafetyLink {
  /** the stall whose charger cabinet it joins (the renderer's stall id) */
  stall: string;
  canopy: CanopyPlant['canopy'];
  route: Pt[];
  routeM: number;
  /** the cable's site length, metres (route x lie + its 2 ends) */
  cableM: number;
}

export interface ArmStop {
  /** the stall whose clean arm it stops */
  stall: string;
  canopy: CanopyPlant['canopy'];
  route: Pt[];
  routeM: number;
  cableM: number;
}

export interface RowEndCable {
  /** the scanner, as canopyGuard names it (row-end-<stall>) */
  scannerId: string;
  /** the stall whose far side it watches */
  stall: string;
  canopy: CanopyPlant['canopy'];
  route: Pt[];
  routeM: number;
  cableM: number;
}

/** One guard field's stop, from the scanner to the robots it stops, as the cables carry it. */
export interface StopPath {
  scannerId: string;
  /** the stall whose side the field watches */
  stall: string;
  side: GuardField['side'];
  stops: GuardedRobot[];
  /** the field's stop crosses from one stall's cabinet to another stall's robot */
  crossesCabinets: boolean;
  /** the stall whose cabinet the scanner is wired into, or null for a row-end scanner (wired to the board) */
  wiredAt: string | null;
  /** the lines it travels, in order */
  lines: string[];
  /** the site cable it travels between the scanner's own lead and the arm's relay, metres */
  siteM: number;
}

export interface CanopyGuardPlant {
  controllers: SafetyController[];
  links: SafetyLink[];
  armStops: ArmStop[];
  rowEnds: RowEndCable[];
  paths: StopPath[];
}

const scannerStall = (id: string): string => id.replace(/^(riser|cabinet-back|row-end)-/, '');

/** The canopy safety controller of each fast-charger canopy and every cable it takes, in the 30-post build. */
export function canopyGuardPlant(): CanopyGuardPlant {
  const stalls = generateStallsV2(30, 0);
  const plants = canopyPlants(3);
  const A = GUARD_CABLE_ALLOWANCE;
  const boardAt = (p: CanopyPlant): Pt => ({ x: mid(p.board.x0, p.board.x1), y: mid(p.board.y0, p.board.y1) });
  const canopyOfXY = (x: number, y: number) => CANOPIES.find((c) => x > c.x && x < c.x + c.w && y > c.y && y < c.y + c.h);

  const links: SafetyLink[] = [];
  for (const cab of cabinetFootprints(stalls)) {
    if (!cab.dc) continue;
    const s = stalls.find((t) => t.id === cab.stallId)!;
    const c = canopyOfXY(s.position.x, s.position.y);
    const p = plants.find((q) => q.canopy === c?.id);
    if (!p) continue;
    const b = boardAt(p);
    const route = [b, { x: p.cx, y: b.y }, { x: p.cx, y: cab.box.cy }, { x: cab.box.cx, y: cab.box.cy }];
    const routeM = pathLength(route) * M;
    links.push({ stall: cab.stallId, canopy: p.canopy, route, routeM, cableM: routeM * A.lie + A.boardTailM + A.cabinetTailM });
  }

  const armStops: ArmStop[] = armRuns().map((r) => ({
    stall: r.stall, canopy: r.canopy, route: r.route, routeM: r.routeM,
    cableM: r.routeM * ARM_CABLE_ALLOWANCE.lie + A.boardTailM,
  }));

  const rowEnds: RowEndCable[] = [];
  for (const q of rowEndScanners(stalls)) {
    const p = plants.find((t) => t.canopy === q.canopy);
    if (!p) continue;
    const b = boardAt(p);
    const route = [{ x: q.x, y: q.y }, { x: p.cx, y: q.y }, { x: p.cx, y: b.y }, b];
    const routeM = pathLength(route) * M;
    rowEnds.push({ scannerId: `row-end-${q.stallId}`, stall: q.stallId, canopy: q.canopy, route, routeM,
                   cableM: routeM * A.lie + A.boardTailM + A.postTailM });
  }

  const linkOf = new Map(links.map((l) => [l.stall, l]));
  const stopOf = new Map(armStops.map((a) => [a.stall, a]));
  const rowOf = new Map(rowEnds.map((r) => [r.scannerId, r]));
  const paths: StopPath[] = [];
  for (const f of canopySafetyFields(stalls)) {
    const row = rowOf.get(f.scannerId);
    const wiredAt = row ? null : scannerStall(f.scannerId);
    const toArm = stopOf.get(f.stallId);
    const lines: string[] = [];
    let siteM = 0;
    if (row) {
      lines.push(`scanner cable from row-end post ${row.stall}`);
      siteM += row.cableM;
    } else {
      lines.push(f.scannerId.startsWith('riser-') ? `CHG-LSF at ${wiredAt}` : `CHG-LSB at ${wiredAt}`);
      lines.push(`CHG-SLK at ${wiredAt}`);
      siteM += linkOf.get(wiredAt!)?.cableM ?? NaN;
    }
    lines.push(`the canopy safety controller`);
    if (f.stops.includes('clean_arm')) {
      lines.push(`CLN-SST at ${f.stallId}`);
      siteM += toArm?.cableM ?? NaN;
    }
    paths.push({ scannerId: f.scannerId, stall: f.stallId, side: f.side, stops: f.stops, crossesCabinets: f.crossesCabinets,
                 wiredAt, lines, siteM });
  }

  const controllers: SafetyController[] = plants.map((p) => {
    const nLinks = links.filter((l) => l.canopy === p.canopy).length;
    const nArms = armStops.filter((a) => a.canopy === p.canopy).length;
    const nRows = rowEnds.filter((r) => r.canopy === p.canopy).length;
    return { canopy: p.canopy, at: boardAt(p), links: nLinks, armStops: nArms, rowEnds: nRows,
             safeOutputsUsed: 2 * nArms, safeInputsUsed: 2 * nRows };
  });
  return { controllers, links, armStops, rowEnds, paths };
}

/** The scanner's own stall, from canopyGuard's scanner id (riser-<stall>, cabinet-back-<stall>, row-end-<stall>). */
export { scannerStall };
