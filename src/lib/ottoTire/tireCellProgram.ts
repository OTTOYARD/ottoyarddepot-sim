/**
 * OTTO-TIRE v2's program: one wheel job, played by the lift and both arms, for one vehicle model.
 *
 * It is v1's program (tireProgram.ts) with the portal taken out. Each side's state is still WHERE THE HEAD IS (the
 * flange's vertical axis from the drive line, its place along the bay, its turn, the spindles' height) and what the head
 * does; `cellAngles` turns that into the arm's 6 joints and its carriage (tireArm.armIK). So a step is a straight line of
 * the head in the bay, the arm follows it, and the middle of a step is a pose the machine passes through.
 *
 * What v2 adds to the job:
 *   - a wheel that comes off the car goes into a cell of the wheel wall, and a new one comes out of another cell;
 *   - a third hold on the tyre (the top finger) while a wheel is carried;
 *   - each axle's cover has its own nest at the tool station;
 *   - the nuts are run down to a seat torque in a star order, then to the full torque. Both with the car on the lift:
 *     the head holds the wheel, so the tightening torque goes round inside the head and the wheel, and the hub does not
 *     need the brake.
 *
 * Frame and units: tireCellSpec.ts (the bay's frame, metres, radians, sim seconds).
 */
import { HEAD, LIFT, SLEW, ZAXIS, COVER_INSET, COVER_RIM } from './tireSpec';
import {
  APPROACH, ARM_STOWED, COVER_PULL, CUPS_AHEAD_OF_MAST, CYCLE_MODEL, GRIP_ON_NUTS, HUB_ANGLE, PULL_OFF, SOCKETS_AHEAD_OF_MAST,
  TIRE_VEHICLES, TRAVEL_FACE_X, TURN_TROL, clampFor, needsSocketSwap, serviceLift, touchRise, trolForFace, trolForWallFace,
  type ArmState, type TireJob, type TireVehicle,
} from './tireProgram';
import { ARM, FINGER, HANG, TOOLS, TRACK, WALL, cellCentreY, cellZ, fingerFor } from './tireCellSpec';
import { armIK, matMul, rotY, rotZ } from './tireArm';

export { CYCLE_MODEL, TIRE_VEHICLES };

// ═══════════════════════════════════════════════════════════════════ THE MACHINE'S STATE ═══
export interface CellSide {
  /** the flange's vertical axis from the drive line (outward, |X|) and along the bay (Z); the head's turn about it
   *  (0 to the car, pi to the wall); the spindles' height; the camber */
  x: number; z: number; slew: number; headY: number; tilt: number;
  /** the carriage on its track (Z) */
  track: number;
  /** the head: the grip slide, each clamp arm, the spindles' turn and pitch circle, the cover slide, the top finger */
  grip: number; clamp: number; a: number; pcd: number; cover: number; finger: number;
}
export interface CellState {
  W: CellSide; E: CellSide;
  liftF: number; liftR: number; armF: ArmState; armR: ArmState;
}
export const SIDES = ['W', 'E'] as const;
export type Side = typeof SIDES[number];

/** The carriage's place for a head at z: TRACK.off south of it. */
export const trackFor = (z: number): number => Math.min(TRACK.travelTo, Math.max(TRACK.travelFrom, z - TRACK.off));
/** A head's place along the bay with its carriage. */
const along = (z: number): Pick<CellSide, 'z' | 'track'> => ({ z, track: trackFor(z) });

const PARK_SIDE: CellSide = {
  x: 2.40, z: TRACK.park + TRACK.off, slew: 0, headY: ZAXIS.to, tilt: 0, track: TRACK.park,
  grip: 0, clamp: HEAD.clampMax, a: 0, pcd: 0.1143, cover: 0, finger: FINGER.from,
};

/** The machine at rest, ready for a car: both arms parked north of the wheel wall, rams down, lift arms stowed. */
export function cellHome(): CellState {
  return { W: { ...PARK_SIDE }, E: { ...PARK_SIDE }, liftF: 0, liftR: 0, armF: { ...ARM_STOWED }, armR: { ...ARM_STOWED } };
}

/** One arm's 6 joints for its side's state. Throws if the head is out of the arm's reach: a program fault. */
export function armJoints(side: Side, q: CellSide): number[] {
  const sgn = side === 'E' ? 1 : -1;                    // the arm's own +z is the bay's +Z on the east side, -Z on the west
  const yaw = (side === 'W' ? 1 : -1) * q.slew;         // the head turns to the wall through the north, away from its carriage
  const R6 = matMul(rotY(yaw), rotZ(q.tilt), rotZ(-Math.PI / 2));
  const p = [TRACK.x - q.x, q.headY + HANG.up - TRACK.deckY, sgn * (q.z - q.track)] as const;
  const j = armIK(ARM, p, R6);
  if (!j) throw new Error(`OTTO-TIRE v2: the ${side} head at x ${q.x}, z ${q.z}, y ${q.headY} is out of the arm's reach`);
  return j;
}

/** The joints the CAD's nodes take for a machine state (names: cad/otto_cad/robots/tire_cell.py). */
export function cellAngles(s: CellState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const side of SIDES) {
    const q = s[side];
    out[`TB_TRACK_${side}`] = q.track;
    armJoints(side, q).forEach((v, i) => { out[`TB_J${i + 1}_${side}`] = v; });
    out[`TB_GRIP_${side}`] = q.grip;
    out[`TB_CLAMPL_${side}`] = q.clamp;
    out[`TB_CLAMPR_${side}`] = q.clamp;
    out[`TB_ACLU_${side}`] = q.a;
    for (let k = 1; k <= 5; k++) out[`TB_PCD${k}_${side}`] = (q.pcd - HEAD.pcdMin) / 2;
    out[`TB_COVER_${side}`] = q.cover;
    out[`TB_FING_${side}`] = q.finger;
  }
  out.TB_RAM_F = s.liftF;
  out.TB_RAM_R = s.liftR;
  for (const [k, q] of [['F', s.armF], ['R', s.armR]] as const) {
    for (const side of SIDES) {
      out[`TB_SW${k}_${side}`] = q.swing;
      out[`TB_RCH${k}_${side}`] = q.reach - LIFT.reach[0];
    }
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════ THE STEPS ═══
/** One side's wheels in a job (the 2 sides mirror): the car's own front and rear wheel, and the 2 new ones of a replacement. */
export type WheelId = 'F' | 'R' | 'NF' | 'NR';
/** Where every wheel of a side is DURING a step: on the head, on a hub (front, rear), or in a cell of the wall. */
export interface WheelBook {
  head: WheelId | null;
  hub: readonly [WheelId | null, WheelId | null];
  cells: readonly { id: WheelId; tier: 0 | 1; col: number }[];
}
export interface CellStep { id: string; label: string; seconds: number; end: CellState; wheels: WheelBook }
export interface CellCycle {
  vehicle: TireVehicle;
  job: TireJob;
  steps: CellStep[];
  total: number;
  stateAt(i: number, u: number): CellState;
  at(t: number): { step: number; angles: Record<string, number> };
}
/** Which cells a job uses, each side: where the front and rear wheels that come off go (floor tier), and where the new
 *  ones come from (upper tier). OTTO-Q gives these from what the wall holds; the defaults are the cycle the tab plays. */
export interface CellPlan { oldCol: [number, number]; newCol: [number, number] }
export const DEFAULT_PLAN: CellPlan = { oldCol: [4, 2], newCol: [4, 2] };

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
function lerpSide(a: CellSide, b: CellSide, u: number): CellSide {
  const o = {} as CellSide;
  for (const k of Object.keys(a) as (keyof CellSide)[]) o[k] = lerp(a[k], b[k], u);
  return o;
}
export function lerpCell(a: CellState, b: CellState, u: number): CellState {
  return {
    W: lerpSide(a.W, b.W, u), E: lerpSide(a.E, b.E, u),
    liftF: lerp(a.liftF, b.liftF, u), liftR: lerp(a.liftR, b.liftR, u),
    armF: { swing: lerp(a.armF.swing, b.armF.swing, u), reach: lerp(a.armF.reach, b.armF.reach, u) },
    armR: { swing: lerp(a.armR.swing, b.armR.swing, u), reach: lerp(a.armR.reach, b.armR.reach, u) },
  };
}

/** How far the head stands back from a wheel in its cell before it closes on it or after it lets go. */
export const CELL_CLEAR = 0.25;
/** A wheel comes into its cell this far over its rollers, then goes down onto them. */
export const CELL_LIFT = 0.02;
/** The flange axis that puts the socket tips `engage` into the tool station's holders, and 0.10 m back from them. */
export const SOCK_IN_X = TOOLS.faceX + TOOLS.engage - SOCKETS_AHEAD_OF_MAST;
export const SOCK_CLEAR_X = TOOLS.faceX - 0.10 - SOCKETS_AHEAD_OF_MAST;
/** The head's axis height with a model's cover in a nest: the cover's rim on the hooks. */
export const nestY = (v: TireVehicle): number => TOOLS.seatY + v.rimR - COVER_RIM;
/** Each axle's cover nest (Z): the front cover's south of the socket post, the rear cover's north of it. */
export const NEST_Z = [TOOLS.z - TOOLS.nestDz, TOOLS.z + TOOLS.nestDz] as const;
/** The seat torque: the first pass of the star order, as a share of the full torque. */
export const SEAT_SHARE = 0.3;

/**
 * The cycle for one vehicle: the lift, then the front axle, then the rear, both arms at once (the 2 sides mirror).
 * Times are nominal sim seconds (ASSUMPTION, docs/OTTO-TIRE-V2-DESIGN.md).
 */
export function cellCycle(v: TireVehicle, job: TireJob = 'replacement', plan: CellPlan = DEFAULT_PLAN): CellCycle {
  const steps: CellStep[] = [];
  let cur = cellHome();
  const both = (f: (q: CellSide) => Partial<CellSide>): Partial<CellState> => ({
    W: { ...cur.W, ...f(cur.W) }, E: { ...cur.E, ...f(cur.E) },
  });
  // where each wheel is: a change is written just before the step it holds from
  let book: WheelBook = {
    head: null, hub: ['F', 'R'],
    cells: job === 'replacement' ? [{ id: 'NF', tier: 1, col: plan.newCol[0] }, { id: 'NR', tier: 1, col: plan.newCol[1] }] : [],
  };
  const hubSet = (axle: 0 | 1, id: WheelId | null): [WheelId | null, WheelId | null] => (axle === 0 ? [id, book.hub[1]] : [book.hub[0], id]);
  /** the head takes the wheel off a hub */
  const takeHub = (axle: 0 | 1) => { book = { ...book, head: book.hub[axle], hub: hubSet(axle, null) }; };
  /** the head's wheel is on a hub */
  const giveHub = (axle: 0 | 1) => { book = { ...book, head: null, hub: hubSet(axle, book.head) }; };
  /** the head's wheel stands in a cell */
  const giveCell = (tier: 0 | 1, col: number) => {
    if (!book.head) throw new Error('OTTO-TIRE v2: the head holds no wheel to set in a cell');
    book = { ...book, head: null, cells: [...book.cells, { id: book.head, tier, col }] };
  };
  /** the head takes the wheel out of a cell */
  const takeCell = (tier: 0 | 1, col: number) => {
    const c = book.cells.find((x) => x.tier === tier && x.col === col);
    if (!c) throw new Error(`OTTO-TIRE v2: no wheel in tier ${tier}, column ${col}`);
    book = { ...book, head: c.id, cells: book.cells.filter((x) => x !== c) };
  };
  const step = (id: string, label: string, seconds: number, change: Partial<CellState>) => {
    cur = { ...cur, ...change };
    steps.push({ id, label, seconds, end: cur, wheels: book });
  };
  /** a move along the bay: the carriage and the head together, timed from the distance */
  const travel = (id: string, label: string, z: number, more: Partial<CellSide> = {}) => {
    const dist = Math.abs(z - cur.W.z);
    step(id, label, Math.max(3, Math.round(dist / TRACK.mps + 2)), both(() => ({ ...along(z), ...more })));
  };
  const pcd = v.facts.pcd;
  const clampOn = clampFor(v.tyreR);
  const fingerOn = fingerFor(v.tyreR);
  const faceGrip = v.faceX + 0.01;
  const coverFace = v.faceX - COVER_INSET;
  const nut = v.facts.fastener;
  const lineX = trolForFace(TRAVEL_FACE_X);
  const cellIn = trolForWallFace(WALL.faceX);
  const cellNear = trolForWallFace(WALL.faceX - CELL_CLEAR);
  const nY = nestY(v);
  const coverAtNest = TOOLS.faceX - CUPS_AHEAD_OF_MAST;

  // a turn: out to the turning line at (or under) the turning height, then J6 alone
  const turn = (id: string, label: string, slew: number) => {
    step(`${id}_line`, 'The heads move out to where they may turn', 3,
      both((q) => ({ x: TURN_TROL, headY: Math.min(q.headY, SLEW.maxHeadY) })));
    step(id, label, 4, both(() => ({ slew })));
  };

  // ── the socket change at the tool station: the head's 5 sockets into ring `put`, the other set out of ring `take` ──
  const sockets = (tag: string, putHex: string, takeHex: string, ringPut: number, ringTake: number) => {
    travel(`${tag}_go`, 'The arms go to the tool stations', TOOLS.z,
      { x: TURN_TROL, headY: Math.min(cur.W.headY, SLEW.maxHeadY), pcd: TOOLS.pcd, a: 0 });
    step(`${tag}_turn`, 'Each head turns to its socket post', 4, both(() => ({ slew: Math.PI })));
    step(`${tag}_put_line`, `The heads line up with the empty holders for the ${putHex} sockets`, 3, both(() => ({ headY: ringPut, x: SOCK_CLEAR_X })));
    step(`${tag}_put`, `The ${putHex} sockets go into their holders. The holders keep them`, 3, both(() => ({ x: SOCK_IN_X })));
    step(`${tag}_put_back`, 'The heads pull back. Each extension\'s ball lock lets its socket go', 3, both(() => ({ x: SOCK_CLEAR_X })));
    step(`${tag}_take_line`, `The heads line up with the ${takeHex} sockets`, 3, both(() => ({ headY: ringTake })));
    step(`${tag}_take`, `Each extension goes into a ${takeHex} socket and locks`, 3, both(() => ({ x: SOCK_IN_X })));
    step(`${tag}_take_back`, `The heads pull back with the ${takeHex} sockets. The axis camera checks all 5`, 3, both(() => ({ x: SOCK_CLEAR_X })));
    step(`${tag}_line`, 'The heads move to where they may turn', 3, both(() => ({ x: TURN_TROL, headY: Math.min(ringTake, SLEW.maxHeadY) })));
    step(`${tag}_back`, 'Each head turns back to the car', 4, both(() => ({ slew: 0 })));
  };

  // ── at a wheel on the car ──
  const reach = (a: string, word: string, z: number) => {
    travel(`${a}_go`, `The arms go to the ${word} wheels`, z, { pcd, x: lineX });
    step(`${a}_lower`, 'The heads go down to the wheels\' height', 4, both(() => ({ headY: v.centreY })));
    step(`${a}_approach`, 'The heads come in, 0.10 m off the tyres. The cameras find each wheel and its nuts and measure the tread. '
      + 'The reader takes each tyre pressure sensor\'s number', 6, both(() => ({ x: trolForFace(v.faceX + APPROACH) })));
  };
  const coverOff = (a: string, word: string, nest: number, z: number) => {
    if (!v.facts.cover) return;
    step(`${a}_cups_out`, 'The suction cups come out past the sockets', 3, both(() => ({ cover: HEAD.cover })));
    step(`${a}_cups_on`, `The cups take hold of the ${word} cover`, 3, both(() => ({ x: coverFace + CUPS_AHEAD_OF_MAST })));
    step(`${a}_cover_off`, 'The cups pull the cover off', 3, both(() => ({ x: lineX + COVER_PULL })));
    turn(`${a}_cover_turn`, 'Each head turns to the wall side with the cover', Math.PI);
    travel(`${a}_cover_go`, 'The arms carry the covers to the tool stations', NEST_Z[nest]);
    step(`${a}_cover_nest`, 'Each cover goes into its nest', 5, both(() => ({ x: coverAtNest, headY: nY })));
    step(`${a}_cover_leave`, 'The cups let go and come back in', 3, both(() => ({ cover: 0, x: TURN_TROL })));
    travel(`${a}_cover_return`, `The arms go back to the ${word} wheels`, z, { headY: Math.min(nY, SLEW.maxHeadY) });
    step(`${a}_cover_back`, 'Each head turns back to the car', 4, both(() => ({ slew: 0 })));
    step(`${a}_regain`, 'The heads go back to the wheels', 6, both(() => ({ x: lineX, headY: v.centreY })));
  };
  const unbolt = (a: string, word: string, hub: number, axle: 0 | 1) => {
    step(`${a}_grip`, `The rollers close on each ${word} tyre below its centre and the finger comes down on its top. The cluster turns to the ${nut}s`, 5,
      both(() => ({ x: trolForFace(faceGrip), clamp: clampOn, finger: fingerOn, a: hub })));
    step(`${a}_nuts_on`, `The sockets go onto the ${nut}s. The grip holds the wheel still`, 3,
      both(() => ({ x: trolForFace(faceGrip) - GRIP_ON_NUTS, grip: GRIP_ON_NUTS })));
    step(`${a}_unbolt`, nut === 'nut' ? 'Each nut breaks free in turn. Then all 5 spin off into their sockets'
      : 'Each bolt breaks free in turn. Then all 5 spin out into their sockets', 16, {});
    step(`${a}_nuts_back`, `The sockets come back with the ${nut}s in them`, 3, both(() => ({ x: trolForFace(faceGrip), grip: 0 })));
    takeHub(axle);
    step(`${a}_pull`, `Each ${word} wheel comes straight off its hub. The force sensor feels it come free`, 4,
      both(() => ({ x: trolForFace(faceGrip + PULL_OFF) })));
    step(`${a}_out`, 'The heads move out, clear of the car', 3, both(() => ({ x: lineX })));
  };
  // a held wheel into a cell (the head already turned to the wall), and the head away from it
  const intoCell = (a: string, word: string, tier: 0 | 1, col: number) => {
    const y = cellCentreY(tier, v.tyreR);
    travel(`${a}_to_cell`, `The arms carry the ${word} wheels to their cells in the wheel wall`, cellZ(col), { headY: y + CELL_LIFT });
    step(`${a}_cell_near`, 'The heads move each wheel up to its cell', 3, both(() => ({ x: cellNear })));
    step(`${a}_cell_in`, 'The heads move each wheel in over its rollers', 3, both(() => ({ x: cellIn })));
    step(`${a}_cell_down`, 'The heads set each wheel down on its rollers. The cell\'s sensor sees it', 2, both(() => ({ headY: y })));
    giveCell(tier, col);
    step(`${a}_release`, 'The rollers and the finger open', 2, both(() => ({ clamp: HEAD.clampMax, finger: FINGER.from })));
    step(`${a}_cell_out`, 'The heads back away from the wheels', 3, both(() => ({ x: TURN_TROL })));
  };
  // a wheel out of a cell (the head turned to the wall, empty)
  const outOfCell = (a: string, word: string, tier: 0 | 1, col: number) => {
    const y = cellCentreY(tier, v.tyreR);
    travel(`${a}_to_take`, `The arms go to the ${word} wheels in the wheel wall`, cellZ(col), { headY: y });
    step(`${a}_take_in`, 'The heads move over the wheels', 3, both(() => ({ x: cellIn })));
    step(`${a}_take_grip`, 'The rollers close on each tyre and the finger comes down', 3, both(() => ({ clamp: clampOn, finger: fingerOn })));
    takeCell(tier, col);
    step(`${a}_take_up`, 'The heads lift the wheels off their rollers', 2, both(() => ({ headY: y + CELL_LIFT })));
    step(`${a}_take_out`, 'The heads back away from the wall with the wheels', 3, both(() => ({ x: TURN_TROL })));
  };
  // a held wheel (the head turned to the wall, at the turning line) to a hub, and tight
  const mount = (a: string, word: string, z: number, axle: 0 | 1) => {
    travel(`${a}_to_axle`, `The arms carry the wheels to the ${word} hubs`, z, { headY: v.centreY });
    step(`${a}_turn_car`, 'Each head turns the wheel to the car', 4, both(() => ({ slew: 0 })));
    step(`${a}_back_in`, 'The heads come back toward the car', 3, both(() => ({ x: lineX })));
    step(`${a}_align`, nut === 'nut' ? `The cameras find the ${word} studs. The rollers turn each wheel to them`
      : `The cameras find the ${word} hub's holes. The rollers turn each wheel to them`, 6, both(() => ({ x: trolForFace(faceGrip + PULL_OFF) })));
    step(`${a}_mount`, nut === 'nut' ? `Each wheel goes onto its ${word} hub, on the studs and the centre bore. The force sensor guides it on`
      : `Each wheel goes onto its ${word} hub's centre spigot. The force sensor guides it on`, 5, both(() => ({ x: trolForFace(faceGrip) })));
    giveHub(axle);
    step(`${a}_nuts_in`, nut === 'nut' ? 'The sockets put the nuts to the studs' : 'The sockets put the bolts to the hub\'s holes', 3,
      both(() => ({ x: trolForFace(faceGrip) - GRIP_ON_NUTS, grip: GRIP_ON_NUTS })));
    step(`${a}_seat`, `All 5 run down. Then each is tightened to ${Math.round(v.facts.torqueNm * SEAT_SHARE)} N m in a star order. The wheel seats on the hub`, 12, {});
    step(`${a}_torque`, `Each is tightened to ${v.facts.torqueNm} N m in a star order. The head records each torque and angle`, 14, {});
    step(`${a}_nuts_out`, 'The sockets come back, empty', 3, both(() => ({ x: trolForFace(faceGrip), grip: 0, a: 0 })));
    step(`${a}_open`, 'The rollers and the finger open', 2, both(() => ({ clamp: HEAD.clampMax, finger: FINGER.from })));
    step(`${a}_away`, 'The heads move out, clear of the car', 3, both(() => ({ x: lineX })));
  };
  const coverOn = (a: string, word: string, nest: number, z: number) => {
    if (!v.facts.cover) return;
    turn(`${a}_cover_fetch`, 'Each head turns to the wall side', Math.PI);
    travel(`${a}_cover_get`, 'The arms go to the tool stations', NEST_Z[nest], { headY: Math.min(nY, SLEW.maxHeadY) });
    step(`${a}_cups_reach`, 'The cups come out to the cover in its nest', 5, both(() => ({ cover: HEAD.cover, x: coverAtNest, headY: nY })));
    step(`${a}_cover_lift`, 'The cups take the cover out of the nest', 3, both(() => ({ x: TURN_TROL })));
    travel(`${a}_cover_bring`, `The arms carry the covers to the ${word} wheels`, z, { headY: Math.min(nY, SLEW.maxHeadY) });
    step(`${a}_cover_return`, 'Each head turns back to the car with the cover', 4, both(() => ({ slew: 0 })));
    step(`${a}_cover_in`, 'The heads bring the covers to the wheels', 6, both(() => ({ x: lineX + COVER_PULL, headY: v.centreY })));
    step(`${a}_cover_press`, 'The cups press each cover back on', 4, both(() => ({ x: coverFace + CUPS_AHEAD_OF_MAST })));
    step(`${a}_cups_in`, 'The cups let go and come back in', 3, both(() => ({ cover: 0, x: lineX })));
  };

  const swap = needsSocketSwap(v.facts);
  const hexMm = `${v.facts.hexMm} mm`;
  const homeHex = `${TOOLS.hexOnHead} mm`;

  step('home', 'Ready. Both arms wait north of the wheel wall', 2, {});
  if (swap) sockets('sock_out', homeHex, hexMm, TOOLS.ringY[0], TOOLS.ringY[1]);
  step('arms_up', 'The lift\'s 2 rams lift their arms out of the floor', 4, { liftF: LIFT.armClearRise, liftR: LIFT.armClearRise });
  step('arms_out', 'The arms swing out and slide to the car\'s lift points. Each pad\'s camera checks its point', 10,
    { armF: { ...v.armFront }, armR: { ...v.armRear } });
  step('pads_touch', 'Each ram rises on its own until both its pads touch', 4, { liftF: touchRise(v.sillFront), liftR: touchRise(v.sillRear) });
  step('lift_up', 'Both rams lift the car 0.50 m together. The locks hold it', 12, { liftF: serviceLift(v.sillFront), liftR: serviceLift(v.sillRear) });

  if (job === 'rotation') {
    // Each side's front wheel goes to the rear hub and its rear wheel to the front hub. The front wheel waits in the wall's
    // waiting cell while the rear wheel moves. Each wheel keeps its own cover: the front's in nest 0, the rear's in nest 1.
    reach('f', 'front', v.frontZ);
    coverOff('f', 'front', 0, v.frontZ);
    unbolt('f', 'front', HUB_ANGLE[0], 0);
    turn('f_turn_wall', 'Each head turns its front wheel to the wall side', Math.PI);
    intoCell('f', 'front', 1, WALL.parkCol);
    travel('r_from_wall', 'The arms go to the rear axle', v.rearZ, { headY: Math.min(cur.W.headY, SLEW.maxHeadY) });
    step('r_face_car', 'Each head turns back to the car', 4, both(() => ({ slew: 0 })));
    reach('r', 'rear', v.rearZ);
    coverOff('r', 'rear', 1, v.rearZ);
    unbolt('r', 'rear', HUB_ANGLE[1], 1);
    // the rear wheel goes straight along the car to the front hub: the head stays turned to the car
    travel('rf_carry', 'The arms carry the rear wheels along the car to the front hubs', v.frontZ);
    step('rf_align', nut === 'nut' ? 'The cameras find the front studs. The rollers turn each wheel to them'
      : 'The cameras find the front hub\'s holes. The rollers turn each wheel to them', 6, both(() => ({ x: trolForFace(faceGrip + PULL_OFF) })));
    step('rf_mount', 'Each wheel goes onto its front hub. The force sensor guides it on', 5, both(() => ({ x: trolForFace(faceGrip) })));
    giveHub(0);
    step('rf_nuts_in', nut === 'nut' ? 'The sockets put the nuts to the studs' : 'The sockets put the bolts to the hub\'s holes', 3,
      both(() => ({ x: trolForFace(faceGrip) - GRIP_ON_NUTS, grip: GRIP_ON_NUTS })));
    step('rf_seat', `All 5 run down. Then each is tightened to ${Math.round(v.facts.torqueNm * SEAT_SHARE)} N m in a star order. The wheel seats on the hub`, 12, {});
    step('rf_torque', `Each is tightened to ${v.facts.torqueNm} N m in a star order. The head records each torque and angle`, 14, {});
    step('rf_nuts_out', 'The sockets come back, empty', 3, both(() => ({ x: trolForFace(faceGrip), grip: 0, a: 0 })));
    step('rf_open', 'The rollers and the finger open', 2, both(() => ({ clamp: HEAD.clampMax, finger: FINGER.from })));
    step('rf_away', 'The heads move out, clear of the car', 3, both(() => ({ x: lineX })));
    coverOn('rf', 'front', 1, v.frontZ);
    // the waiting front wheels: out of the wall, onto the rear hubs
    turn('w_turn', 'Each head turns to the wall side', Math.PI);
    outOfCell('w', 'waiting front', 1, WALL.parkCol);
    mount('w', 'rear', v.rearZ, 1);
    coverOn('w', 'rear', 0, v.rearZ);
  } else {
    for (const axle of [0, 1] as const) {
      const a = axle === 0 ? 'f' : 'r';
      const word = axle === 0 ? 'front' : 'rear';
      const z = axle === 0 ? v.frontZ : v.rearZ;
      reach(a, word, z);
      coverOff(a, word, axle, z);
      unbolt(a, word, HUB_ANGLE[axle], axle);
      turn(`${a}_turn_old`, 'Each head turns its old wheel to the wall side', Math.PI);
      intoCell(a, 'old', 0, plan.oldCol[axle]);
      outOfCell(`${a}_new`, 'new', 1, plan.newCol[axle]);
      mount(a, word, z, axle);
      coverOn(a, word, axle, z);
    }
  }
  step('up', 'The heads go up to the travel height', 3, both(() => ({ headY: Math.min(ZAXIS.to, SLEW.maxHeadY), x: lineX })));
  if (swap) sockets('sock_back', hexMm, homeHex, TOOLS.ringY[1], TOOLS.ringY[0]);
  travel('park', 'Both arms go back north of the wheel wall', PARK_SIDE.z, { ...PARK_SIDE, pcd });
  step('lift_down', 'The locks open. The lift lowers the car onto its wheels', 12, { liftF: touchRise(v.sillFront), liftR: touchRise(v.sillRear) });
  step('pads_off', 'The rams lower the pads off the sills', 4, { liftF: LIFT.armClearRise, liftR: LIFT.armClearRise });
  step('arms_in', 'The arms slide in and swing back along the drive line', 10, { armF: { ...ARM_STOWED }, armR: { ...ARM_STOWED } });
  step('arms_down', 'The rams lower the arms into the floor. The car may go', 4, { liftF: 0, liftR: 0 });

  const total = steps.reduce((t, s) => t + s.seconds, 0);
  const starts = steps.map((_, i) => steps.slice(0, i).reduce((t, s) => t + s.seconds, 0));
  const stateAt = (i: number, u: number) => lerpCell(i === 0 ? steps[0].end : steps[i - 1].end, steps[i].end, Math.min(1, Math.max(0, u)));
  return {
    vehicle: v, job, steps, total, stateAt,
    at(t: number) {
      const tt = ((t % total) + total) % total;
      let i = steps.length - 1;
      while (i > 0 && starts[i] > tt) i--;
      const u = steps[i].seconds > 0 ? Math.min(1, (tt - starts[i]) / steps[i].seconds) : 1;
      return { step: i, angles: cellAngles(stateAt(i, u)) };
    },
  };
}

/** The machine holding one model's wheels (front or rear): the preset the tab offers and the clash check tests. */
export function cellGripState(v: TireVehicle, axle: 'front' | 'rear'): CellState {
  const h = cellHome();
  const z = axle === 'front' ? v.frontZ : v.rearZ;
  const q = (): CellSide => ({
    ...h.W, ...along(z), x: trolForFace(v.faceX + 0.01), slew: 0, headY: v.centreY, clamp: clampFor(v.tyreR), finger: fingerFor(v.tyreR), pcd: v.facts.pcd,
  });
  return {
    ...h, W: q(), E: q(),
    liftF: serviceLift(v.sillFront), liftR: serviceLift(v.sillRear), armF: { ...v.armFront }, armR: { ...v.armRear },
  };
}

/** Both heads at a cell of the wall with a model's wheel: the preset for each tier, and the reach test's far corners. */
export function cellWallState(v: TireVehicle, tier: 0 | 1, col: number): CellState {
  const h = cellHome();
  const q = (): CellSide => ({
    ...h.W, ...along(cellZ(col)), x: trolForWallFace(WALL.faceX), slew: Math.PI, headY: cellCentreY(tier, v.tyreR),
    clamp: clampFor(v.tyreR), finger: fingerFor(v.tyreR), pcd: v.facts.pcd,
  });
  return { ...h, W: q(), E: q() };
}

/** Both heads at the torque check ring: each spindle on a transducer's hex. A daily check, not a step of a job. */
export function cellCheckState(): CellState {
  const h = cellHome();
  const q = (): CellSide => ({ ...h.W, ...along(TOOLS.z), x: SOCK_IN_X, slew: Math.PI, headY: TOOLS.ringY[2], pcd: TOOLS.pcd });
  return { ...h, W: q(), E: q() };
}
