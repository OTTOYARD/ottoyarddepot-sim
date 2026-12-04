// ============================================================================
// siteArch — what the arrival inspection arch takes from the site, measured on the site plan: its supply from the
// nearest canopy board, the network from that board's switch, and the conduits from its pedestal to its units in the road.
//
// Chase kept the arch on 2026-12-01 (docs/ROBOT-VISION.md section 8, step 3). Its power and network run was the one thing
// about it left unmeasured. It is the 30-post build's, as siteFeeders.ts, siteCanopy.ts and siteService.ts are.
//
// THE CLASS (what a drive-through inspection system of this kind asks of a site; no maker's sheet for a full arch with
// roof and underbody cameras was found, so an adjacent class stands in): a drive-through tire and body inspection
// system's sheet, "Form QS07560-00, 08-25" (https://globalassets.hunter.com/download/assets/QS07560-00_QCD+Inspec+Live+
// Spec+sheet.pdf/cc0e79f8884211f0a14b8ef50b21c777, read 2026-12-01), asks for "115-230V, 15 Amp*, 50/60 Hz, 1 Ph **" with
// "* Amperage shown is minimal circuit rating" and "** Isolated Ground Recommended", an Ethernet cable for its link, 20
// "MBps" each way with its body cameras, and conduits of 3 in. minimum from its pedestal to its road units. It also asks
// for 600 lux on the lane, which the arch gives with its own lights. Its towers stand 3,200 to 3,962 mm apart face to face:
// the arch's legs are 3.83 m apart (sitePlan.ARRIVAL_ARCH), inside that range.
//
// THE SUPPLY (ASSUMPTION: the site's electrical design sets it; this is the shortest that keeps the arch on the depot's
// own plant): from the nearest canopy board, which TX-AUX already feeds (siteCanopy.ts), a 3-pole breaker and a 480 V,
// 3-phase branch in the duct bank to the arch's pedestal (sitePlan.arrivalArchPedestal), where a small transformer, 480 V
// to 208Y/120 V, and a panel give the arch its own circuits. The transformer makes the arch's supply its own system, with
// its ground bonded there, which is how the class's isolated ground is met. A 3-phase branch keeps the board's phases
// balanced: a single-phase tap on 2 of them would load one of the board's feed conductors about 12 % above the others
// and put that line's drop at about 3.0 % (worked on 2026-12-01 with the numbers below), on the 3 % line.
//
// THE LOAD (ASSUMPTION): the class's minimum circuit, 15 A at 208 V, counted as the arch's computer, cameras and road
// units all at once; and 1.0 kVA for what the class does not have, the arch's light strips and the pedestal's heater and
// fan. The board's feed is checked with it added (siteCanopy.canopyBoards).
//
// THE ROUTE (ASSUMPTION): out of the board's foot into a duct, south under the pavement to the pedestal's line, and east to
// the pedestal. It crosses no building or yard (siteArch.test.ts). A conductor is bought by the route x 1.03 and 3.0 m of
// ends (0.75 m down from the board, 0.75 m up into the pedestal, 1.0 m to the board's breaker and 0.5 m in the pedestal).
//
// THE CONDUCTOR is the smallest copper size whose 75 °C ampacity (NEC Table 310.16: 14 AWG 20 A, 12 AWG 25 A, 10 AWG 35 A;
// https://elliottelectric.com/StaticPages/ElectricalReferences/ElectricalTables/Allowable_Ampacities.aspx, read through a
// web search on 2026-11-17 for siteService.ts) carries the transformer's full primary current and keeps the drop under 3 %.
// NEC 240.4(D) protects 14 AWG at 15 A (sourced in siteService.ts), which is the board's breaker (ASSUMPTION).
//
// THE NETWORK: a Cat 6A cable from the board's network switch (siteCanopy.ts: it holds the canopy's switch, fed with fibre
// from the office) to the pedestal's switch, held under a twisted-pair channel's 90 m of fixed cable (ANSI/TIA-568-B,
// sourced in siteFeeders.ts).
// ============================================================================
import { ARRIVAL_ARCH, ARRIVAL_ARCH_UNITS, EXIT_ARCH, GATE_ARCH_TRAVEL, canopyPlants, gateArchPedestal, type CanopyPlant, type GateArchGeom } from './sitePlan';
import { NETWORK_ALLOWANCE } from './siteFeeders';
import { awgMm2, copperOhmPerM } from './siteCanopy';

const M = 0.4785;                                       // metres per plan unit (sitePlan's yardstick)

type Pt = { x: number; y: number };
const pathLength = (pts: Pt[]): number =>
  pts.slice(1).reduce((s, p, i) => s + Math.abs(p.x - pts[i].x) + Math.abs(p.y - pts[i].y), 0);
const mid = (a: number, b: number) => (a + b) / 2;

/** The arch's supply (ASSUMPTION: see the header). */
export const ARCH_SUPPLY = {
  /** the class's minimum circuit (Form QS07560-00), at the pedestal's 208 V */
  classAmps: 15, classVolts: 208,
  /** the arch's light strips and the pedestal's heater and fan */
  otherKva: 1.0,
  /** the pedestal's transformer, 480 V delta to 208Y/120 V, 3 phase */
  transformerKva: 6, primaryVolts: 480,
  /** the board's 3-pole breaker */
  breakerA: 15,
} as const;

/** What the arch draws, kVA. */
export const archLoadKva = (): number => (ARCH_SUPPLY.classAmps * ARCH_SUPPLY.classVolts) / 1000 + ARCH_SUPPLY.otherKva;

/** What a conductor is bought by, beyond its route (ASSUMPTION: see the header). */
export const ARCH_FEED_ALLOWANCE = { lie: 1.03, endsM: 3.0 } as const;

/** Copper conductors by NEC Table 310.16, 75 °C column (AWG, amperes). */
export const ARCH_AMPACITY_75C = [[14, 20], [12, 25], [10, 35]] as const;

/** The canopy board an arch takes its supply and network from: the one with the shortest run to its pedestal. */
export function archBoard(plants: CanopyPlant[] = canopyPlants(3), arch: GateArchGeom = ARRIVAL_ARCH): CanopyPlant {
  const p = gateArchPedestal(arch);
  const at = { x: mid(p.x0, p.x1), y: mid(p.y0, p.y1) };
  const run = (k: CanopyPlant) => Math.abs(mid(k.board.x0, k.board.x1) - at.x) + Math.abs(mid(k.board.y0, k.board.y1) - at.y);
  return plants.reduce((best, k) => (run(k) < run(best) ? k : best));
}

export interface ArchFeed {
  /** the canopy whose board feeds it */
  board: CanopyPlant['canopy'];
  /** the route from the board's foot to the pedestal's middle, plan units */
  route: Pt[];
  routeM: number;
  /** a conductor's length, metres (route x lie + ends) */
  feedM: number;
  /** the Cat 6A cable's length from the board's switch to the pedestal's, metres */
  networkM: number;
  loadKva: number;
  /** the transformer's full primary current, A: what the branch is sized for */
  designAmps: number;
  conductor: string;
  ampacity: number;
  /** the branch's drop at the transformer's full primary current, per cent of 480 V */
  dropPct: number;
  /** the conduits from the pedestal to the road units, in the class's 3 in. minimum: to the underbody unit, from it to
   *  the west tire plate, and across to the east plate, metres */
  roadConduits: { to: string; m: number }[];
}

/** A gate arch's supply, network and road conduits; by default the arrival arch's. */
export function archFeed(a: GateArchGeom = ARRIVAL_ARCH, travel: 'north' | 'south' = GATE_ARCH_TRAVEL.arrival): ArchFeed {
  const k = archBoard(canopyPlants(3), a);
  const p = gateArchPedestal(a);
  const at = { x: mid(p.x0, p.x1), y: mid(p.y0, p.y1) };
  const foot = { x: mid(k.board.x0, k.board.x1), y: mid(k.board.y0, k.board.y1) };
  const route = [foot, { x: foot.x, y: at.y }, at];
  const routeM = pathLength(route) * M;
  const feedM = routeM * ARCH_FEED_ALLOWANCE.lie + ARCH_FEED_ALLOWANCE.endsM;
  const networkM = routeM * NETWORK_ALLOWANCE.lie + NETWORK_ALLOWANCE.endsM;
  const s = ARCH_SUPPLY;
  const designAmps = (s.transformerKva * 1000) / (Math.sqrt(3) * s.primaryVolts);
  const drop = (n: number) => (100 * Math.sqrt(3) * designAmps * copperOhmPerM(awgMm2(n)) * feedM) / s.primaryVolts;
  const [n, ampacity] = ARCH_AMPACITY_75C.find(([g, a]) => a >= designAmps && drop(g) < 3) ?? ARCH_AMPACITY_75C[ARCH_AMPACITY_75C.length - 1];
  // the road units, where ArrivalArch.tsx draws them: the underbody unit across the lane under the arch, and the tire
  // plates past it at the wheel tracks, the way the car goes on (north of the arrival arch, south of the exit arch)
  const U = ARRIVAL_ARCH_UNITS, dir = travel === 'north' ? -1 : 1;
  // the underbody unit's end on the pedestal's side of the lane
  const ux = a.pedestal === 'east' ? a.cx + a.clear / 2 - 0.3 : a.cx - a.clear / 2 + 0.3;
  const tNear = a.cy + dir * (a.depth / 2 + 0.3), tc = tNear + dir * (a.plate / 2);
  const westPlate = { x: a.cx - U.tireDxU, y: tNear }, eastPlate = { x: a.cx + U.tireDxU, y: tc };
  const roadConduits = [
    { to: 'underbody unit', m: pathLength([at, { x: ux, y: at.y }, { x: ux, y: a.cy }]) * M },
    { to: 'west tire plate', m: pathLength([{ x: westPlate.x, y: a.cy + dir * 0.6 }, westPlate]) * M },
    { to: 'east tire plate', m: pathLength([{ x: westPlate.x + U.tireWU / 2, y: tc }, { x: eastPlate.x - U.tireWU / 2, y: tc }]) * M },
  ];
  return {
    board: k.canopy, route, routeM, feedM, networkM, loadKva: archLoadKva(), designAmps,
    conductor: `3 x ${n} AWG copper and an equipment ground`, ampacity, dropPct: drop(n), roadConduits,
  };
}

/** The exit arch's supply, network and road conduits (sitePlan.EXIT_ARCH, 2026-12-04): the same class, load and rules as
 *  the arrival arch's, from the canopy board nearest its own pedestal. */
export function exitArchFeed(): ArchFeed {
  return archFeed(EXIT_ARCH, GATE_ARCH_TRAVEL.exit);
}
