// ============================================================================
// vehicleQCard — the "Q card": one car's OTTO-Q workflow, as the tap-on-a-car card shows it.
// ============================================================================
// Chase, 2026-10-01: "I just want each vehicle to be able to be tapped and a Q card to pop up and show its list of
// completed and needed services and time frames for each and any progress meters."
//
// His model: a car pings OTTO-Q on its way back; OTTO-Q answers with a needs-based sequence of stations (charge ->
// wash -> detail/service -> staging -> ready); the car works through it and each step is ticked off. OTTO-Q may
// re-assign a FUTURE step (another wash bay when the booked one goes down), never one that has begun, and can always
// fall back to a temporary hold until it re-orchestrates.
//
// Pure: no React, no client, no clock. It READS records and formats them; it decides nothing. Every field below comes
// from one of these, all already on the wire (no new RPC):
//
//   ottoq_depot_cards (contract 1.5)  the car's plan steps (its itinerary legs: the last 12 done (3 before 1.5), the
//                                     current one with progress_pct / expected_end / eta_source / over_plan_min, the
//                                     next 5 with their planned window and overdue_min; each with its station,
//                                     to_stall_code, since 1.5), its needs (svc, status, done_at, performed_by,
//                                     awaiting_triage), its live bookings (purpose, stall_code, window, need_atom), the
//                                     bookings OTTO-Q replaced or let go this visit (plan_changes, 1.5), its state, SoC,
//                                     target and stall.                              otto-q-core 0460/0506-0512, 0592
//   ottoq_twin_snapshot               the car's live state and SoC, its open visit (atoms with est_min, SoC on
//                                     arrival), its timed legs inside the +/-10 min window (to_stall per leg, and
//                                     'amended' legs a re-plan replaced), the stalls held for it (reserved_by), and its
//                                     open arm cycle.
//   ottoq_activity_feed_v2 (vehicle)  the car's own decisions: a re-booking (reservation_reopt / rebook), a bay
//                                     displacement (displace_and_bind), a re-timed plan (itinerary_amended) and a hold.
//   the motion driver (renderer)      what the car's stall's OTTO-CLEAN ARM is doing now (its phase), when one is
//                                     working on it: the one input that is not a record, and only ever words.
//
// The one rule: a missing number is null and is drawn "—", never 0. A missing list is `published: false`, never [].
// ============================================================================
import type { ActivityFeedRow } from "@/store/activityFeedStore";
import type { TwinLeg, TwinSnapshot, TwinVehicle } from "@/lib/ottoTwin";
import { stateWord } from "@/lib/ottoqFunnel";
import { clockCT, listWords, placeName, serviceWord } from "@/lib/plainWords";

/** What a gap in a number or a time looks like on the card. */
export const DASH = "—";

// ── inputs: ottoq_depot_cards, contract 1.5 (only the keys the card reads) ────────────────────────────────────────
export interface QStepRecord {
  seq: number;
  leg_type: string;
  /** 'done' | 'current' | 'upcoming' (an open set: anything else reads as upcoming) */
  status: string;
  /** the service a leg was planned for (0506), e.g. readiness_check on an `inspect` leg */
  atom?: string | null;
  planned_start?: string | null;
  planned_end?: string | null;
  actual_start?: string | null;
  actual_end?: string | null;
  /** current step only: 0..100 */
  progress_pct?: number | null;
  /** current step only (0507/0509): when it will end */
  expected_end?: string | null;
  /** 'charge_physics' (calibrated on the live session) or 'plan' */
  eta_source?: string | null;
  /** current step only: whole minutes past its planned duration, null until it is */
  over_plan_min?: number | null;
  /** upcoming step only: whole minutes its planned start is behind the clock */
  overdue_min?: number | null;
  /** 1.5 (0592): the station the leg goes to, absent when the leg names none */
  to_stall_code?: string | null;
  to_stall_kind?: string | null;
}
export interface QNeedRecord {
  svc: string;
  status?: string | null;
  done_at?: string | null;
  must_do?: boolean | null;
  performed_by?: string | null;
  awaiting_triage?: boolean | null;
  triage_verdict?: string | null;
  /** otto-q-core 0758: when the work started and ends, the sim clock as the engine wrote them */
  started_at?: string | null;
  ends_at?: string | null;
  /** 0758, on the snapshot's atoms: the twin stall whose cleaning arm does this work */
  robot_stall_id?: string | null;
}
export interface QBookingRecord {
  booking_id?: string | null;
  purpose?: string | null;
  state?: string | null;
  stall_code?: string | null;
  stall_kind?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  why?: string | null;
  need_atom?: string | null;
  booked_by?: string | null;
}
/** 1.5 (0592): a booking of this visit OTTO-Q replaced (superseded) or let go before use (released). */
export interface QPlanChangeRecord {
  purpose?: string | null;
  need_atom?: string | null;
  stall_code?: string | null;
  stall_kind?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  state?: string | null;
  release_reason?: string | null;
  booked_at?: string | null;
}
export interface QDepotCard {
  vehicle_id: string;
  display_name?: string | null;
  oem?: string | null;
  state?: string | null;
  soc?: number | null;
  target_soc?: number | null;
  stall?: { id?: string | null; code?: string | null; kind?: string | null } | null;
  reservations?: QBookingRecord[] | null;
  /** 1.5: absent on an older contract, which the card reads as "not published" */
  plan_changes?: QPlanChangeRecord[] | null;
  card?: {
    urgency?: string | null;
    dispatch_due_at?: string | null;
    needs?: QNeedRecord[] | null;
    steps?: QStepRecord[] | null;
    current_step?: QStepRecord | null;
    next_step?: QStepRecord | null;
  } | null;
}

export interface QCardInputs {
  vehicleId: string;
  /** the renderer's label, used only when no record names the car */
  label?: string | null;
  /** the car's ottoq_depot_cards entry, or null when the cards have not answered for this run */
  card?: QDepotCard | null;
  snapshot?: TwinSnapshot | null;
  /** stall id -> stall code, from the twin layout (the snapshot names stalls by id only) */
  stallCodes?: ReadonlyMap<string, string> | null;
  /** the car's own decisions, any order (ottoq_activity_feed_v2, p_vehicle_id) */
  feed?: readonly ActivityFeedRow[] | null;
  /**
   * What the car's stall's OTTO-CLEAN ARM is doing now, as the motion driver plays it (TwinMotionDriver.cabinArmFor),
   * or null when no arm is working on this car. `phase` is the arm's cycle phase; `sideA`/`sideB` name the car's
   * flanks it cleans first and second; `done` is true once the arm has finished this car's cycle (before the twin
   * closes the step, which it does on its next tick).
   */
  cabinArm?: {
    phase: string; sideA: "left" | "right"; sideB: "left" | "right"; done?: boolean; stops?: readonly ("a" | "b")[];
    waiting?: boolean; portNotDone?: boolean; portPartDone?: boolean; widens?: readonly boolean[];
  } | null;
  /**
   * What the car's wash bay's rollover machine is doing now, as the motion driver plays it (TwinMotionDriver.washBayFor),
   * or null when the car is not in a wash bay the machine works for it in. `interior` is a detail seat (the cabin is
   * cleaned first); `done` is true once the program has run to its end, before the twin moves the car on.
   */
  bayWash?: { phase: string; interior: boolean; done?: boolean } | null;
  /**
   * What the car's service bay's OTTO-TIRE machine is doing now, as the motion driver plays it
   * (TwinMotionDriver.tireBayFor), or null when it is not working for this car. `phase` is the session's (home,
   * working, finishing); `step` is the program step's sentence while it works; `done` is true once it has finished
   * this car's program, before the twin moves the car on.
   */
  bayTire?: { phase: string; job: "replacement" | "rotation" | null; step: string | null; done?: boolean } | null;
}

// ── output ────────────────────────────────────────────────────────────────────────────────────────────────────────
export type QStepState = "done" | "current" | "upcoming";

export interface QStep {
  key: string;
  label: string;
  state: QStepState;
  /** where: "fast charger 04", or null when no record names the station */
  place: string | null;
  /** the station's window: a booking's, else the step's planned window */
  from: string | null;
  to: string | null;
  /** 'booked' when the window is a live reservation, 'planned' when it is the leg's own window */
  windowKind: "booked" | "planned" | null;
  /** done: when it finished */
  doneAt: string | null;
  /** current: 0..100 */
  progress: number | null;
  /** current: when it will end, and how that was worked out */
  eta: string | null;
  etaSource: "charge physics" | "plan" | null;
  overPlanMin: number | null;
  overdueMin: number | null;
  /** the car is driving to this step right now */
  enRoute: boolean;
  /** OTTO-Q moved this step to another station before it began; `was` names the old one when a record does */
  reassigned: { at: string | null; was: string | null } | null;
}

export interface QNeed {
  svc: string;
  label: string;
  state: "done" | "active" | "open" | "deferred" | "dropped";
  doneAt: string | null;
  estMin: number | null;
  mustDo: boolean;
  note: string | null;
}

/**
 * The interior clean the car's fast-charger stall's OTTO-CLEAN ARM does during the charge (otto-q-core 0758).
 * Chase, 2026-10-19: the card shows it beginning, in progress, and completed with its check.
 */
export interface QCabinClean {
  state: "starting" | "in_progress" | "done";
  /** what is happening, in short sentences */
  words: string;
  /** 0..100 through the twin's step at the snapshot's clock; null when done or when a time is missing */
  progress: number | null;
  startedAt: string | null;
  endsAt: string | null;
  doneAt: string | null;
}

/**
 * The car's seat in a wash bay, played by the bay's rollover machine (otto-q-core 0746 times it, 0762 publishes it).
 * Chase, 2026-10-20: "the machine moves back and forth over it several times to wash and rinse and blow dry".
 */
export interface QBayWash {
  state: "starting" | "in_progress" | "done";
  /** 'Robotic wash', or 'Robotic detail' for a detail seat (the cabin first, then the wash) */
  title: string;
  /** what is happening, in short sentences */
  words: string;
  /** 0..100 through the twin's seat at the snapshot's clock; null when a time is missing */
  progress: number | null;
  startedAt: string | null;
  endsAt: string | null;
}

/**
 * The car's seat in a service bay (otto-q-core 0762 `bay_seat`, 0843 `work`). A tire job (a worn set, or the quarterly
 * rotation) is the bay's OTTO-TIRE machine's work; any other service-bay work (a fault repair, a sensor calibration,
 * scheduled maintenance, a body repair) is a technician's, and the machine stays at home.
 */
export interface QBayService {
  state: "starting" | "in_progress" | "done";
  /** what the seat is for, in words: 'Fault repair', 'Tire rotation', 'Fault repair and tire rotation' */
  title: string;
  /** who does it: 'by a technician', 'by the bay's tire machine', or both */
  by: string;
  /** what is happening, in short sentences: the tire machine's step, or what the technician does */
  words: string;
  /** why OTTO-Q seated the car here: the engine's reason when the seat carries one, else the seat itself */
  why: string;
  /** 0..100 through the twin's seat at the snapshot's clock; null when a time is missing */
  progress: number | null;
  startedAt: string | null;
  endsAt: string | null;
  /** the seat's work, as service codes */
  work: string[];
  /** a technician renews the brakes on this seat (otto-q-core 0870), with the tire machine's arms parked */
  brakes: boolean;
}

export interface QCard {
  vehicleId: string;
  name: string;
  /** which records answered: the card needs at least one */
  sources: { card: boolean; snapshot: boolean; feed: boolean };
  state: { code: string | null; words: string };
  battery: {
    now: number | null;
    target: number | null;
    /** now as a share of target, 0..100, or null when either is missing */
    ofTarget: number | null;
    onArrival: number | null;
  };
  /** where the car is and what is happening there */
  now: {
    what: string;
    place: string | null;
    progress: number | null;
    eta: string | null;
    etaSource: "charge physics" | "plan" | null;
    overPlanMin: number | null;
    /** the OTTO-CHARGE ARM's phase on this car, when an arm cycle is open on it */
    arm: string | null;
  };
  next: QStep | null;
  /** the plan in order; `published: false` when no record carried the car's steps */
  steps: { published: boolean; items: QStep[]; earlierHidden: boolean };
  needs: { published: boolean; items: QNeed[] };
  /** the stall's cleaning arm's work on this car, or null when its visit has none */
  cabinClean: QCabinClean | null;
  bayWash: QBayWash | null;
  /** the car's seat in a service bay: what it is for, who does it, and why, or null when it is in no service bay */
  bayService: QBayService | null;
  hold: { words: string; place: string | null; until: string | null } | null;
  /** plan changes the car's own decisions record, newest first */
  changes: { at: string | null; words: string }[];
  /** rule 9: no car leaves below its charge target or with a service open */
  leave: { cleared: boolean | null; words: string };
  dueAt: string | null;
  urgency: string | null;
  asOf: string | null;
}

// ── vocabulary ────────────────────────────────────────────────────────────────────────────────────────────────────
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const cap = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
/** "1:05 PM", or "—". */
export const clock = (iso: string | null | undefined): string => (iso && !Number.isNaN(Date.parse(iso)) ? clockCT(iso) : DASH);
/** "72%", or "—". */
export const pctText = (n: number | null | undefined): string => (typeof n === "number" && Number.isFinite(n) ? `${Math.round(n)}%` : DASH);

/** The step names a card shows. Founder's words for the stations; plainWords for the services. */
const STEP_WORD: Record<string, string> = {
  stage: "staging",
  depart: "ready to leave",
  arrive: "arrive",
  charge_dcfc: "fast charge",
  charge_l2: "charge",
};
export function stepLabel(s: Pick<QStepRecord, "leg_type" | "atom">): string {
  const k = s.atom || s.leg_type;
  return cap(STEP_WORD[k] ?? STEP_WORD[s.leg_type] ?? serviceWord(k));
}

/** Booking purposes that can serve a leg type (ottoq_stall_bookings.purpose). */
const PURPOSES: Record<string, readonly string[]> = {
  charge_dcfc: ["charge_dcfc"],
  charge_l2: ["charge_l2"],
  wash: ["wash"],
  detail: ["detail"],
  service: ["service"],
  inspect: ["inspect"],
  stage: ["staging", "temp_hold", "perimeter_hold"],
};
const HOLD_PURPOSES = new Set(["temp_hold", "perimeter_hold"]);
const TRAVEL = new Set(["taxi"]);

/** need status -> how the card draws it. Anything unknown is still owed (the conservative reading of rule 9). */
export function needState(status: string | null | undefined): QNeed["state"] {
  switch (String(status ?? "").trim().toLowerCase()) {
    case "done": case "complete": case "completed": return "done";
    case "in_progress": case "active": return "active";
    case "deferred": return "deferred";
    case "cancelled": case "canceled": case "skipped": return "dropped";
    default: return "open";
  }
}

const verbOf = (r: ActivityFeedRow): string => (typeof r.rationale?.verb === "string" ? (r.rationale.verb as string) : "");
const HOLD_WHY: Record<string, string> = {
  hold_in_queue: "service bays busy",
  hold_no_space: "no free stall",
  hold_no_bay: "no free bay",
  hold_in_staging: "parked until it can leave",
};
/**
 * A standing hold's reason in words. A hold for a space names the kind of space the decision asked for (its
 * stall_type, bay_stall_type or purpose: "no free wash bay"), because a car in the wash line is not waiting for a
 * service bay or for any stall. With no kind on the row, the verb's own words.
 */
export function holdWhy(r: ActivityFeedRow): string {
  const verb = verbOf(r);
  if (verb === "hold_in_staging") return HOLD_WHY.hold_in_staging;
  const rat: Record<string, unknown> = r.rationale ?? {};
  const kind = [rat.stall_type, rat.bay_stall_type, rat.wanted_type, rat.purpose]
    .find((k): k is string => typeof k === "string" && k !== "");
  const word = kind ? placeName(null, kind) : "";
  if (word && (verb === "hold_no_space" || verb === "hold_no_bay" || verb === "hold_in_queue" || r.outcome === "noop_no_candidate")) {
    return `no free ${word}`;
  }
  return HOLD_WHY[verb] ?? "no free stall of the right type";
}

/**
 * Where OTTO-Q does each kind of required work, by the service's lane in the engine's catalog (otto-q-core
 * service_cadence_policy, read 2026-12-06; at the twin depot a deep clean is done at a fast-charger post, 0817).
 * Listed in the order the card names them. A service missing here is not named.
 */
const WAITS_FOR: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["a service bay", ["fault_repair", "mechanical_pm", "sensor_calibration", "tire_replacement", "tire_rotation", "cosmetic_repair"]],
  ["a charger", ["charge"]],
  ["a wash bay", ["exterior_wash"]],
  ["a fast-charger post for its cabin clean", ["interior_deep_clean"]],
  ["a technician", ["item_retrieval", "triage_check", "interior_inspection", "interior_tidy", "sensor_clean", "perimeter_walkaround"]],
  ["its software update", ["software_update"]],
  ["its data upload", ["data_offload"]],
  ["its last check", ["readiness_check"]],
];

/**
 * What a car parked in staging waits for: the places its open required work needs, in words ("a wash bay and a
 * technician"), or "" when no open required work is known. Work under way, done, moved or dropped is not waited for.
 */
export function waitsForWords(needs: readonly Pick<QNeed, "svc" | "state" | "mustDo">[]): string {
  const open = new Set(needs.filter((n) => n.mustDo && n.state === "open").map((n) => n.svc));
  return listWords(WAITS_FOR.filter(([, svcs]) => svcs.some((s) => open.has(s))).map(([place]) => place));
}
const ARM_WORD: Record<string, string> = { mate: "connects", demate: "disconnects", charging: "connected" };

/** Who did a service, as the chips say it. */
const BY: Record<string, string> = {
  charger_sensors: "by the charger's sensors",
  stall_cabin_robot: "by the stall's cleaning arm",
};
/** The stall's cleaning arm's work on a need: performed_by on the cards, robot_stall_id on the snapshot's atoms. */
const byCleaningArm = (n: QNeedRecord | null | undefined): boolean =>
  !!n && (n.performed_by === "stall_cabin_robot" || (typeof n.robot_stall_id === "string" && n.robot_stall_id !== ""));

/**
 * The cleaning arm's phase in words (ASD-STE100: short sentences, active voice), and whether it is still starting.
 * The arm opens the doors, moves to the first side, cleans it, moves to the second side, cleans it, moves out and
 * closes the doors. An unknown phase reads as the plain fact that the arm is cleaning.
 */
export function cabinArmWords(
  phase: string, sideA: "left" | "right", sideB: "left" | "right", done = false, stops: readonly ("a" | "b")[] = ["a", "b"],
  state: { waiting?: boolean; portNotDone?: boolean; portPartDone?: boolean; widens?: readonly boolean[] } = {},
): { starting: boolean; words: string } {
  // the charger stands on side B. A door on its side is opened only while the charge arm is still and clear of it.
  if (phase === "home" && state.portNotDone && state.portPartDone) {
    return { starting: false, words: `The arm did not complete the ${sideB} side. The charge arm was in the way of a door.` };
  }
  if (phase === "home" && state.portNotDone) {
    return { starting: false, words: `The arm did not clean the ${sideB} side. The charge arm was in the way of the doors.` };
  }
  if (state.waiting) return { starting: false, words: `The arm waits for the charge arm. The ${sideB} doors stay closed.` };
  if (phase === "home") {
    return done
      ? { starting: false, words: "The arm is done. The doors are closed." }
      : { starting: true, words: "The arm starts when the car is in the stall." };
  }
  if (phase === "doors_open") return { starting: true, words: "The doors open." };
  if (phase === "return") return { starting: false, words: "The arm moves back to its start position." };
  if (phase === "doors_close") return { starting: false, words: "The doors close." };
  // a phase is a move at one door opening: "<move>_<a|b|c|d>". The car's program says which side each opening is on
  // (one opening a side on most cars, two a side on a four-door car).
  const cut = phase.lastIndexOf("_");
  const move = phase.slice(0, cut);
  const at = ["a", "b", "c", "d"].indexOf(phase.slice(cut + 1));
  if (cut < 0 || at < 0 || at >= stops.length) return { starting: false, words: "The arm cleans the cabin." };
  const side = (i: number) => (stops[i] === "a" ? sideA : sideB);
  // `widens[i]`: stop i is the same door opening as the stop before it, now with all its doors open (the stop
  // before had one sliding door of two open, the one that is clear of the charge arm)
  const moveTo = (i: number) => (i > 0 && stops[i - 1] === stops[i]
    ? state.widens?.[i]
      ? `The arm moves to the full door opening on the ${side(i)} side.`
      : `The arm moves to the next door on the ${side(i)} side.`
    : `The arm moves to the ${side(i)} side.`);
  switch (move) {
    case "swing": case "lower": case "descend": case "enter":
      return { starting: at === 0, words: moveTo(at) };
    case "clean": return { starting: false, words: `The arm cleans the ${side(at)} side.` };
    case "exit": case "ascend": case "raise":
      if (at + 1 < stops.length) return { starting: false, words: moveTo(at + 1) };
      // out of the car at the last opening: the mast goes up, the wand turns up, and the arm goes back over the roof
      return { starting: false, words: move === "exit" ? "The arm moves out of the car." : "The arm moves back to its start position." };
    default: return { starting: false, words: "The arm cleans the cabin." };
  }
}
/**
 * The wash machine's phase in words (ASD-STE100), and whether it is still starting. The machine makes six passes over
 * the car; a detail seat first opens the doors and vacuums the cabin with two wands. An unknown phase reads as the
 * plain fact that the machine washes the car.
 */
export function bayWashWords(phase: string, done = false): { starting: boolean; words: string } {
  switch (phase) {
    case "home": return done
      ? { starting: false, words: "Done. The car can leave." }
      : { starting: true, words: "The machine starts when the car stops under it." };
    case "settle": return { starting: true, words: "The car stops under the machine." };
    case "to_cabin": return { starting: true, words: "The machine moves to the doors." };
    case "doors_open": return { starting: false, words: "The doors open." };
    case "wands_down": case "wands_in": return { starting: false, words: "The wands go into the cabin." };
    case "vacuum": return { starting: false, words: "The wands vacuum the cabin." };
    case "wands_out": case "wands_up": return { starting: false, words: "The wands come out of the cabin." };
    case "doors_close": return { starting: false, words: "The doors close." };
    case "to_start": return { starting: false, words: "The machine moves to the front of the car." };
    case "soak": return { starting: false, words: "Pass 1 of 6: pre-soak." };
    case "wash_1": return { starting: false, words: "Pass 2 of 6: water jets." };
    case "wash_2": return { starting: false, words: "Pass 3 of 6: water jets." };
    case "rinse": return { starting: false, words: "Pass 4 of 6: rinse." };
    case "dry_1": return { starting: false, words: "Pass 5 of 6: air dry." };
    case "dry_2": return { starting: false, words: "Pass 6 of 6: air dry." };
    case "done": return { starting: false, words: "Done. The car can leave." };
    case "retract": case "return": return { starting: false, words: "The seat ended. The machine moves back to its start position." };
    default: return { starting: false, words: "The machine washes the car." };
  }
}

/** The service bay's tire jobs (otto-q-core 0842): the bay's OTTO-TIRE machine does these, a technician the rest. */
export const TIRE_SERVICES: ReadonlySet<string> = new Set(["tire_replacement", "tire_rotation"]);

/** What a technician does for each kind of service-bay work, in one short sentence (ASD-STE100). */
const TECH_WORDS: Record<string, string> = {
  fault_repair: "A technician repairs the fault.",
  sensor_calibration: "A technician calibrates the sensors.",
  mechanical_pm: "A technician does the scheduled maintenance.",
  cosmetic_repair: "A technician repairs the body.",
};
/**
 * What the technicians do on a seat, in words. `brakes` (otto-q-core 0870): the maintenance includes new brakes, which
 * a technician fits with the tire machine's arms parked out of the way (Chase, 2026-12-06); `tireWork` says whether the
 * machine also has a tire job on the seat, so the arms park when it is done.
 */
export function technicianWords(work: readonly string[], brakes = false, tireWork = false): string {
  const tech = work.filter((w) => !TIRE_SERVICES.has(w));
  if (!tech.length) return "";
  const renew = brakes && tech.includes("mechanical_pm");
  const lines = [...new Set(tech.map((w) =>
    w === "mechanical_pm" && renew
      ? tireWork
        ? "A technician renews the brakes when the tire machine has parked its arms, and does the scheduled maintenance."
        : "A technician renews the brakes and does the scheduled maintenance. The tire machine stays parked."
      : TECH_WORDS[w] ?? "A technician does the work."))];
  return lines.join(" ");
}

/**
 * The tire machine's session in words (ASD-STE100), and whether it is still starting: its program step's own sentence
 * while it works, and the plain facts before it starts and after it ends.
 */
export function bayTireWords(phase: string, step: string | null, done = false): { starting: boolean; words: string } {
  if (done) return { starting: false, words: "Done. The machine is home and the lift is down." };
  if (phase === "working") return { starting: false, words: step ? `${step.replace(/\.$/, "")}.` : "The tire machine works on the wheels." };
  if (phase === "finishing") return { starting: false, words: "The seat ended. The machine goes home and lowers the car." };
  return { starting: true, words: "The tire machine starts when the car stands on the lift." };
}

/** Why a booking was replaced or let go (ottoq_stall_bookings.release_reason), in words. Unknown reasons read as given. */
const RELEASE_WORD: Record<string, string> = {
  superseded_by_enacted_decision: "replaced by a newer decision",
  superseded_by_enacted_same_purpose: "replaced",
  superseded_by_enacted_other_charger: "moved to another charger",
  window_elapsed: "time window not used",
  replanned_no_window: "no time window in the new plan",
  replanned_beyond_horizon: "moved to a later time",
  no_show_grace_elapsed: "the car did not arrive in time",
  charge_session_faulted: "charger fault",
};
export const releaseWords = (r: string | null | undefined): string =>
  r ? RELEASE_WORD[r] ?? r.replace(/_/g, " ") : "replaced";

/** The car's rows since its last departure, oldest first: the visit it is on. */
export function currentVisitRows(rows: readonly ActivityFeedRow[]): ActivityFeedRow[] {
  const sorted = [...rows].sort((a, b) =>
    Date.parse(a.occurred_at) - Date.parse(b.occurred_at) || (a.decision_seq ?? 0) - (b.decision_seq ?? 0));
  let start = 0;
  sorted.forEach((r, i) => {
    if (r.action === "redeployment" && verbOf(r) === "deploy" && r.outcome === "enacted") start = i + 1;
  });
  return sorted.slice(start);
}

// ── the card ──────────────────────────────────────────────────────────────────────────────────────────────────────
export function buildQCard(inp: QCardInputs): QCard {
  const id = inp.vehicleId;
  const dc = inp.card ?? null;
  const work = dc?.card ?? null;
  const snap = inp.snapshot ?? null;
  const tv: TwinVehicle | null = snap?.fleet?.vehicles?.find((v) => v?.id === id) ?? null;
  const visit = tv?.visit ?? null;
  const codes = inp.stallCodes ?? null;
  const codeOf = (stallId: string | null | undefined): string | null => (stallId ? codes?.get(stallId) ?? null : null);
  const legs: TwinLeg[] = (snap?.legs ?? []).filter((l) => l?.vehicle_id === id);
  const visitRows = currentVisitRows(Array.isArray(inp.feed) ? inp.feed : []);

  // ── who and what state ──
  const name = dc?.display_name || inp.label?.split(" · ")[0] || tv?.av_id || id;
  const stateCode = tv?.state ?? dc?.state ?? null;

  // ── battery: the twin's live SoC first (it polls faster), the card's otherwise; target from the engine ──
  const now = num(tv?.soc) ?? num(dc?.soc);
  const target = num(dc?.target_soc) ?? num(visit?.target_soc);
  const ofTarget = now !== null && target !== null && target > 0 ? Math.max(0, Math.min(100, (now / target) * 100)) : null;

  // ── re-assignments the records carry ──
  // (1) the car's own decisions: a re-booking onto a better stall, a bay displacement
  const rebooks = visitRows.filter((r) =>
    r.outcome === "enacted" && (r.action === "reservation_reopt" || verbOf(r) === "rebook" || verbOf(r) === "displace_and_bind"));
  // (2) the snapshot's amended legs: a dwell leg a re-plan replaced, still inside the +/-10 min window
  const amended = legs.filter((l) => l.status === "amended" && l.kind !== "travel");
  // (3) contract 1.5: this visit's bookings OTTO-Q replaced or let go, oldest first
  const planChanges: QPlanChangeRecord[] | null = Array.isArray(dc?.plan_changes) ? dc!.plan_changes! : null;

  // ── steps ──
  const stepRecs = Array.isArray(work?.steps) ? [...work!.steps!].sort((a, b) => a.seq - b.seq) : null;
  const bookings = (dc?.reservations ?? []).filter((b) => b && (b.state == null || b.state === "held" || b.state === "active"));
  const used = new Set<QBookingRecord>();
  const bookingFor = (s: QStepRecord): QBookingRecord | null => {
    const fits = bookings.filter((b) => !used.has(b) && (
      (s.atom && b.need_atom === s.atom) || (b.purpose && (PURPOSES[s.leg_type] ?? []).includes(b.purpose))));
    if (!fits.length) return null;
    const t = Date.parse(s.planned_start ?? "");
    fits.sort((a, b) => Math.abs(Date.parse(a.starts_at ?? "") - t) - Math.abs(Date.parse(b.starts_at ?? "") - t) || 0);
    used.add(fits[0]);
    return fits[0];
  };
  const legFor = (s: QStepRecord): TwinLeg | null =>
    legs.find((l) => l.status !== "amended" && l.seq === s.seq && l.leg_type === s.leg_type) ?? null;

  const isCurrent = (s: QStepRecord) => s.status === "current";
  const currentRec = stepRecs?.find(isCurrent) ?? work?.current_step ?? null;
  const drivingNow = !!currentRec && TRAVEL.has(currentRec.leg_type);

  const items: QStep[] = [];
  let enRouteMarked = false;
  for (const s of stepRecs ?? []) {
    if (TRAVEL.has(s.leg_type)) continue; // a drive between stations is shown as "on the way to" the next one
    const state: QStepState = s.status === "done" ? "done" : s.status === "current" ? "current" : "upcoming";
    const leg = legFor(s);
    const booking = state === "done" ? null : bookingFor(s);
    const stallCode = (state === "current" ? dc?.stall?.code ?? codeOf(tv?.stall_id) : null)
      ?? s.to_stall_code ?? codeOf(leg?.to_stall ?? leg?.from_stall) ?? booking?.stall_code ?? null;
    const place = stallCode
      ? placeName(stallCode, state === "current" ? dc?.stall?.kind ?? s.to_stall_kind ?? null : s.to_stall_kind ?? booking?.stall_kind ?? null)
      : null;
    const stallId = leg?.to_stall ?? (state === "current" ? tv?.stall_id ?? dc?.stall?.id ?? null : null);

    // re-assigned: a re-booking that names this station, or an amended leg of this type that went somewhere else
    let reassigned: QStep["reassigned"] = null;
    if (state !== "done") {
      const hit = rebooks.filter((r) => (stallCode && r.target === stallCode)
        || (stallId && typeof r.rationale?.stall_id === "string" && r.rationale.stall_id === stallId)).pop();
      if (hit) reassigned = { at: hit.occurred_at, was: null };
      const old = stallId ? amended.find((l) => l.leg_type === s.leg_type && !!l.to_stall && l.to_stall !== stallId) : undefined;
      if (old) reassigned = { at: reassigned?.at ?? null, was: codeOf(old.to_stall) ? placeName(codeOf(old.to_stall)) : null };
      // 1.5: a booking for this step's work that OTTO-Q replaced, at another station
      const fitsStep = (c: QPlanChangeRecord) => c.state === "superseded" && !!c.stall_code && c.stall_code !== stallCode
        && ((!!s.atom && c.need_atom === s.atom) || (!!c.purpose && (PURPOSES[s.leg_type] ?? []).includes(c.purpose)));
      const prior = (planChanges ?? []).filter(fitsStep).pop();
      if (prior) reassigned = { at: reassigned?.at ?? null, was: reassigned?.was ?? placeName(prior.stall_code!, prior.stall_kind ?? null) };
    }

    const enRoute = drivingNow && !enRouteMarked && state === "upcoming";
    if (enRoute) enRouteMarked = true;
    const es = s.eta_source === "charge_physics" ? "charge physics" : s.eta_source === "plan" ? "plan" : null;
    items.push({
      key: `${s.seq}-${s.leg_type}`,
      label: stepLabel(s),
      state,
      place,
      from: booking?.starts_at ?? (state === "done" ? s.actual_start ?? s.planned_start : state === "current" ? s.actual_start ?? s.planned_start : s.planned_start) ?? null,
      to: booking?.ends_at ?? (state === "current" ? s.expected_end ?? s.planned_end : state === "done" ? s.actual_end ?? s.planned_end : s.planned_end) ?? null,
      windowKind: booking ? "booked" : (s.planned_start || s.planned_end) ? "planned" : null,
      doneAt: state === "done" ? s.actual_end ?? null : null,
      progress: state === "current" ? num(s.progress_pct) : null,
      eta: state === "current" ? s.expected_end ?? null : null,
      etaSource: state === "current" ? es : null,
      overPlanMin: state === "current" ? num(s.over_plan_min) : null,
      overdueMin: state === "upcoming" ? num(s.overdue_min) : null,
      enRoute,
      reassigned,
    });
  }
  const doneShown = (stepRecs ?? []).filter((s) => s.status === "done").length;
  // the cards carry the newest 3 finished steps before contract 1.5 and 12 since (0592); plan_changes marks 1.5
  const doneCap = planChanges !== null ? 12 : 3;

  // ── needs: the card's (with done_at), else the snapshot visit's atoms; est_min joins from the snapshot ──
  const estBySvc = new Map<string, number>();
  for (const a of visit?.atoms ?? []) { const e = num(a?.est_min); if (a?.svc && e !== null && !estBySvc.has(a.svc)) estBySvc.set(a.svc, e); }
  const needRecs: QNeedRecord[] | null = Array.isArray(work?.needs) ? work!.needs! : Array.isArray(visit?.atoms) ? visit!.atoms : null;
  const needs: QNeed[] = (needRecs ?? []).filter((n) => n && n.svc).map((n) => {
    const st = needState(n.status);
    const note = n.awaiting_triage ? "waits for the quick check"
      : n.performed_by && BY[n.performed_by] ? BY[n.performed_by]
      : byCleaningArm(n) ? BY.stall_cabin_robot
      : n.triage_verdict ? `quick check: ${n.triage_verdict}`
      : st === "deferred" ? "moved to next visit" : null;
    return {
      svc: n.svc, label: cap(serviceWord(n.svc)), state: st,
      doneAt: st === "done" ? n.done_at ?? null : null,
      estMin: estBySvc.get(n.svc) ?? null, mustDo: n.must_do === true, note,
    };
  });

  // ── the stall's cleaning arm: the interior tidy it does, from the card's need (or the snapshot's atom) ──
  let cabinClean: QCabinClean | null = null;
  const tidyRec = (needRecs ?? []).find((n) => n?.svc === "interior_tidy" && byCleaningArm(n))
    ?? (visit?.atoms ?? []).find((a) => a?.svc === "interior_tidy" && byCleaningArm(a as QNeedRecord)) as QNeedRecord | undefined;
  if (tidyRec) {
    // the snapshot's atom carries the times when the card's need does not (or the cards have not answered)
    const atom = (visit?.atoms ?? []).find((a) => a?.svc === "interior_tidy") as QNeedRecord | undefined;
    const startedAt = tidyRec.started_at ?? atom?.started_at ?? null;
    const endsAt = tidyRec.ends_at ?? atom?.ends_at ?? null;
    const st = needState(tidyRec.status);
    if (st === "done") {
      cabinClean = { state: "done", words: "Done.", progress: null, startedAt, endsAt, doneAt: tidyRec.done_at ?? atom?.done_at ?? null };
    } else if (st === "active") {
      const t0 = Date.parse(startedAt ?? ""), t1 = Date.parse(endsAt ?? ""), at = Date.parse(snap?.run?.sim_clock ?? "");
      const progress = Number.isFinite(t0) && Number.isFinite(t1) && Number.isFinite(at) && t1 > t0
        ? Math.max(0, Math.min(100, ((at - t0) / (t1 - t0)) * 100)) : null;
      const live = inp.cabinArm ? cabinArmWords(inp.cabinArm.phase, inp.cabinArm.sideA, inp.cabinArm.sideB, inp.cabinArm.done, inp.cabinArm.stops, inp.cabinArm) : null;
      cabinClean = {
        state: live?.starting ? "starting" : "in_progress",
        words: live?.words ?? "The arm cleans the cabin.",
        progress, startedAt, endsAt, doneAt: null,
      };
    }
  }

  // ── the wash bay's machine: the twin's seat (0762), played by the bay's rollover gantry ──
  let bayWash: QBayWash | null = null;
  const inWashBay = stateCode === "in_wash_bay" || stateCode === "in_detail_bay";
  if (inWashBay && (tv?.bay_seat || inp.bayWash)) {
    const startedAt = tv?.bay_seat?.since ?? null;
    const endsAt = tv?.bay_seat?.ends_at ?? null;
    const t0 = Date.parse(startedAt ?? ""), t1 = Date.parse(endsAt ?? ""), at = Date.parse(snap?.run?.sim_clock ?? "");
    const progress = Number.isFinite(t0) && Number.isFinite(t1) && Number.isFinite(at) && t1 > t0
      ? Math.max(0, Math.min(100, ((at - t0) / (t1 - t0)) * 100)) : null;
    const live = inp.bayWash ? bayWashWords(inp.bayWash.phase, inp.bayWash.done) : null;
    const interior = inp.bayWash?.interior ?? stateCode === "in_detail_bay";
    // with no machine drawn (the 2D view), the seat's own clock says whether the work has begun
    const state: QBayWash["state"] = inp.bayWash?.done ? "done"
      : live ? (live.starting ? "starting" : "in_progress")
      : progress !== null && progress > 0 ? "in_progress" : "starting";
    bayWash = {
      state,
      title: interior ? "Robotic detail" : "Robotic wash",
      words: live?.words ?? (interior ? "The machine cleans the cabin, then washes the car." : "The machine washes the car."),
      progress, startedAt, endsAt,
    };
  }

  // ── the service bay: the twin's seat (0762), for the work OTTO-Q seated it for (0843). A tire job is the bay's
  //    OTTO-TIRE machine's (0842); any other work is a technician's, and the machine stays at home. ──
  let bayService: QBayService | null = null;
  if (stateCode === "in_service_bay" && (tv?.bay_seat || inp.bayTire)) {
    const seat = tv?.bay_seat ?? null;
    const work = Array.isArray(seat?.work) ? seat!.work!.filter((w): w is string => typeof w === "string" && w !== "") : [];
    const startedAt = seat?.since ?? null;
    const endsAt = seat?.ends_at ?? null;
    const t0 = Date.parse(startedAt ?? ""), t1 = Date.parse(endsAt ?? ""), at = Date.parse(snap?.run?.sim_clock ?? "");
    const progress = Number.isFinite(t0) && Number.isFinite(t1) && Number.isFinite(at) && t1 > t0
      ? Math.max(0, Math.min(100, ((at - t0) / (t1 - t0)) * 100)) : null;
    const tireWork = work.some((w) => TIRE_SERVICES.has(w)) || !!inp.bayTire?.job;
    const techWork = work.some((w) => !TIRE_SERVICES.has(w));
    const tire = tireWork && inp.bayTire ? bayTireWords(inp.bayTire.phase, inp.bayTire.step, inp.bayTire.done) : null;
    // 0870: the seat renews the brakes (maintenance with the brakes at 65% or more), a technician's job with the
    // tire machine's arms parked
    const brakes = seat?.brakes === true && work.includes("mechanical_pm");
    const tech = technicianWords(work, brakes, tireWork);
    const words = [tire?.words ?? (tireWork ? "The tire machine works on the wheels." : null), tech || null]
      .filter(Boolean).join(" ") || "A technician does the work.";
    const state: QBayService["state"] = inp.bayTire?.done && !techWork ? "done"
      : progress !== null && progress >= 100 ? "done"
      : tire && !tire.starting ? "in_progress"
      : progress !== null && progress > 0 ? "in_progress" : "starting";
    const workWords = listWords([...work.map(serviceWord), ...(brakes ? ["brake renewal"] : [])]);
    // the engine's reason per service when the seat carries one, else what the seat itself says
    const reasons = seat?.why && typeof seat.why === "object"
      ? work.map((w) => (typeof seat.why![w] === "string" && seat.why![w] ? `${cap(serviceWord(w))}: ${seat.why![w]}` : null)).filter(Boolean)
      : [];
    const why = reasons.length
      ? `${reasons.join(". ")}.`
      : `OTTO-Q seated it here${startedAt ? ` at ${clock(startedAt)}` : ""} for its ${workWords || "service"}.`;
    bayService = {
      state,
      title: workWords ? cap(workWords) : "Service",
      by: tireWork && techWork ? "by a technician and the bay's tire machine" : tireWork ? "by the bay's tire machine" : "by a technician",
      words, why, progress, startedAt, endsAt, work, brakes,
    };
  }

  // ── now ──
  const cur = items.find((s) => s.state === "current") ?? null;
  const nextStep = items.find((s) => s.state === "upcoming") ?? null;
  const cycle = (snap?.arm?.cycles ?? []).find((c) => c?.vehicle_id === id) ?? null;
  const arm = cycle ? `Charge arm ${ARM_WORD[cycle.direction] ?? cycle.direction.replace(/_/g, " ")}${cycle.retry_count > 0 ? ` (retry ${cycle.retry_count})` : ""}` : null;
  const herePlace = dc?.stall?.code ? placeName(dc.stall.code, dc.stall.kind ?? null) : codeOf(tv?.stall_id) ? placeName(codeOf(tv?.stall_id)) : null;
  const nowBlock: QCard["now"] = drivingNow
    ? { what: nextStep ? `On the way to ${nextStep.label.toLowerCase()}` : "Driving", place: nextStep?.place ?? null,
        progress: num(currentRec?.progress_pct), eta: currentRec?.expected_end ?? currentRec?.planned_end ?? null,
        etaSource: currentRec?.eta_source === "plan" ? "plan" : null, overPlanMin: num(currentRec?.over_plan_min), arm }
    : cur
      ? { what: cur.label, place: cur.place ?? herePlace, progress: cur.progress, eta: cur.eta, etaSource: cur.etaSource, overPlanMin: cur.overPlanMin, arm }
      // a car seated in a service bay with no step on a plan (one on the depot when its run began) is there for its
      // seat's work: say what, until when
      : bayService
        ? { what: bayService.title, place: herePlace, progress: bayService.progress, eta: bayService.endsAt, etaSource: null, overPlanMin: null, arm }
        : { what: cap(stateWord(stateCode)), place: herePlace, progress: null, eta: null, etaSource: null, overPlanMin: null, arm };

  // the seat's work is open until the seat is done, whether or not a record lists it (a car on the depot when its run
  // began has no visit, and the cards list no needs for it)
  if (bayService && bayService.state !== "done") {
    for (const w of bayService.work) {
      if (needs.some((n) => n.svc === w)) continue;
      needs.push({
        svc: w, label: cap(serviceWord(w)), state: "active", doneAt: null, estMin: null, mustDo: true,
        note: TIRE_SERVICES.has(w) ? "by the bay's tire machine" : "by a technician, in the service bay",
      });
    }
  }

  // ── hold: a temporary-hold booking, a standing wait, or parked in staging with no step under way ──
  let hold: QCard["hold"] = null;
  const holdBooking = bookings.find((b) => b.purpose && HOLD_PURPOSES.has(b.purpose));
  const last = visitRows[visitRows.length - 1];
  const waiting = last && last.standing !== false && (last.outcome === "noop_no_candidate" || Object.prototype.hasOwnProperty.call(HOLD_WHY, verbOf(last)));
  if (holdBooking) {
    hold = { words: "Staging hold until OTTO-Q makes a new plan", place: holdBooking.stall_code ? placeName(holdBooking.stall_code, holdBooking.stall_kind ?? null) : null, until: holdBooking.ends_at ?? null };
  } else if (waiting) {
    hold = { words: `Waiting: ${holdWhy(last)}`, place: herePlace, until: null };
  } else if ((stateCode === "staged_awaiting_service" || stateCode === "emergency_staged") && !cur && !drivingNow) {
    // name what it waits for, from its own open required work (otto-q-core 0866, 0869: a car leaves with none open)
    const waitsFor = waitsForWords(needs);
    hold = {
      words: waitsFor ? `In temporary staging. It waits for ${waitsFor}.` : "In temporary staging until its next step",
      place: herePlace, until: null,
    };
  }

  // ── plan changes, from the car's own decisions ──
  const changes: QCard["changes"] = [];
  for (const r of visitRows) {
    if (r.outcome !== "enacted") continue;
    if (r.action === "reservation_reopt" || verbOf(r) === "rebook") {
      changes.push({ at: r.occurred_at, words: `Re-booked to ${placeName(r.target) || "another stall"}` });
    } else if (verbOf(r) === "displace_and_bind") {
      changes.push({ at: r.occurred_at, words: `Moved to ${placeName(r.target) || "another bay"}` });
    } else if (r.action === "itinerary_amended") {
      const s = num(r.rationale?.shift_s);
      changes.push({ at: r.occurred_at, words: s === null ? "Plan times changed" : `Plan times changed by ${Math.round(s / 60)} min` });
    }
  }
  // 1.5: the bookings themselves, which a feed row may not have named (oldest first, like the rows above)
  for (const c of planChanges ?? []) {
    const where = c.stall_code ? placeName(c.stall_code, c.stall_kind ?? null) : "a stall";
    const window = c.starts_at && c.ends_at ? ` (was ${clock(c.starts_at)}–${clock(c.ends_at)})` : "";
    const why = releaseWords(c.release_reason);
    const verb = c.state === "superseded" ? "Replaced" : "Cancelled";
    // "Replaced: …, replaced" says nothing twice: a plain replacement carries no reason
    changes.push({ at: null, words: `${verb}: ${where}${window}${why.toLowerCase() === verb.toLowerCase() ? "" : `, ${why}`}` });
  }
  changes.reverse();

  // ── rule 9: no car leaves below its charge target or with a service open ──
  const open = needs.filter((n) => n.state === "open" || n.state === "active");
  const needsKnown = needRecs !== null;
  const batteryOk = now !== null && target !== null ? now >= target : null;
  let leave: QCard["leave"];
  // a service known to be open holds the car whatever else is unpublished (a seat's work, rule 9)
  if ((batteryOk === null || !needsKnown) && open.length === 0) {
    const parts = [batteryOk === null ? "battery or target" : null, !needsKnown ? "services" : null].filter(Boolean);
    leave = { cleared: null, words: `Leave check: ${DASH}. Not published: ${parts.join(", ")}.` };
  } else if (batteryOk && open.length === 0) {
    leave = { cleared: true, words: "Ready to leave. Battery at target. All services done." };
  } else {
    const parts = [
      batteryOk === false ? `Battery ${pctText(now)} of ${pctText(target)}` : null,
      open.length ? `${open.length} ${open.length === 1 ? "service" : "services"} open: ${open.map((n) => n.label.toLowerCase()).join(", ")}` : null,
    ].filter(Boolean);
    leave = { cleared: false, words: `Not ready to leave. ${parts.join(". ")}.` };
  }

  return {
    vehicleId: id,
    name,
    sources: { card: !!dc, snapshot: !!tv, feed: (inp.feed?.length ?? 0) > 0 },
    state: { code: stateCode, words: cap(stateWord(stateCode)) },
    battery: { now, target, ofTarget, onArrival: num(visit?.soc_at_arrival) },
    now: nowBlock,
    next: nextStep,
    steps: { published: stepRecs !== null, items, earlierHidden: doneShown >= doneCap },
    needs: { published: needsKnown, items: needs },
    cabinClean,
    bayWash,
    bayService,
    hold,
    changes,
    leave,
    dueAt: work?.dispatch_due_at ?? null,
    urgency: work?.urgency ?? visit?.urgency ?? null,
    asOf: snap?.run?.sim_clock ?? null,
  };
}

/** stall id -> code from the twin layout. */
export function stallCodeMap(stalls: readonly { id: string; code: string }[] | null | undefined): Map<string, string> {
  return new Map((stalls ?? []).filter((s) => s?.id && s?.code).map((s) => [s.id, s.code]));
}
