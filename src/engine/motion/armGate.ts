// ============================================================================
// armGate.ts — THE DEPART GATE. The renderer's half of the founder's rule:
//
//   "stay connected the entire time until the car is at desired SoC and then the
//    arm gets ready to disconnect and retract back … and THEN the vehicle can
//    move."
//
// The first two clauses already shipped. `vehicleMayMove()` in
// lib/ottoChargeArm/armStateMachine.ts has always been the definition of the
// third — a whitelist, total over its input, failing to "held" on anything it
// does not recognise — and until this file existed NOTHING IN THE MOTION PATH
// CALLED IT. A car could pull away from a DCFC stall with the arm still inside
// its charge port.
//
// WHY THE GATE LIVES HERE AND NOT IN THE ARM COMPONENT.
// The arm's phase is stepped inside ChargingArm.tsx's R3F frame loop, in a ref
// that nothing outside that component can read (its dev-only __arms map exists
// precisely because the value is otherwise unreachable). The motion driver is a
// plain module with no access to the scene graph. So the driver evaluates the
// SAME reducer — advanceArmSession, imported, not reimplemented — over the SAME
// inputs, and both are started and released by the SAME shared fact: the
// vehicle's roster status, which the driver publishes and the component reads.
// There is one definition of the cycle (armStateMachine) and one reducer
// (roboticService); this is a second EVALUATION of them, not a second model.
//
// The two evaluations can therefore differ by at most the frame in which the
// roster flip is observed. The driver sees it first, so on paper it could open
// the gate up to one frame (~16 ms) before the component's arm finishes its
// retract. Two things bound that: the hold is also asserted by OTTO-Q's own
// robotic tether (an independent authority — either one holding is enough), and
// a car released from rest needs far longer than a frame to move a body length.
//
// FAIL-SAFE DIRECTION, stated explicitly because it is the opposite of the arm's:
//   · armStateMachine.vehicleMayMove fails to HELD on an unknown phase — right,
//     because it is answering about an arm that is definitely there.
//   · THIS gate fails to NOT-HELD on an unknown STALL — right, because the
//     question here is "is there an arm on this stall at all?", and the answer
//     for an L2 stall, a wash bay, a staging spot, or a stall no session has
//     ever touched is no. Holding a car because a signal is absent would freeze
//     the depot; that is the deadlock the brief forbids.
//
// And the hold is BOUNDED even when a signal is stuck — see HOLD_CAP_S.
// ============================================================================
import { ARM_SUBSTEP_S } from "@/lib/ottoChargeArm/roboticService";
import { chargeArmState, newMateSeq, stepMateSeq, type ChargeArmState, type MateSeq } from "@/lib/ottoChargeArm/mateSequence";
import { armMateFor, type ArmMate, type TwinPort } from "@/lib/ottoChargeArm/vehiclePort";
import type { FleetModelKey } from "@/lib/fleetModels/assign";
import {
  armElapsedS, playArmSession, IDLE_SESSION, stallHasArm, MIN_DEMATE_SPEED, MAX_ARM_CLOCK_STEP_S,
  type ArmSession,
} from "@/lib/ottoChargeArm/roboticService";
import {
  vehicleMayMove, DISCONNECT_SECONDS, type ArmPhase,
} from "@/lib/ottoChargeArm/armStateMachine";

/**
 * Largest sim-clock step treated as elapsed time, seconds: beyond it a step is worth
 * none. ONE value with ChargingArm's, in roboticService (armElapsedS), because the depot
 * clock can JUMP (a scrub, a run change, a snapshot from a new run) and a jump is not
 * thirty seconds of the world happening. Played, it would run a whole release in one
 * step — and here that would silently open the gate. (Until 2026-10-21 this gate clamped
 * a jump to 30 s and the component dropped it, which was safe only while the reducer
 * took 2 s a call whatever it was given.)
 */
export { MAX_ARM_CLOCK_STEP_S };

/**
 * Longest physically possible release, sim seconds.
 *
 * DISCONNECT_SECONDS / MIN_DEMATE_SPEED = 11.5 / 0.4 = 28.75 s at the shipped
 * timings — what roboticService's own clamp allows when OTTO-Q's tether deadline
 * is very distant. Nothing legitimate takes longer to let go.
 *
 * A FUNCTION, not a const: DISCONNECT_SECONDS is now served by the backend
 * (`ottoq_twin_snapshot` -> arm.timings) and can change mid-run. Frozen at
 * module load this would have gone on describing the timings the bundle
 * happened to ship with, which is the same drift the seam was built to end —
 * just relocated into the renderer.
 */
export function maxPhysicalDemateS(): number {
  return DISCONNECT_SECONDS / MIN_DEMATE_SPEED;
}

/**
 * Hard ceiling on how long the gate may hold one car in a TRANSIENT phase, in
 * sim seconds.
 *
 * DERIVED, not chosen. The worst legitimate uninterrupted hold outside
 * 'charging' is a full reach followed by a maximally slow release:
 *   CONNECT_SECONDS (18.5) + maxPhysicalDemateS() (28.75) = 47.25 s.
 * 60 clears that and can then only fire on a signal that is wedged — at which
 * point the car moves. A car frozen forever by a stuck signal is the failure
 * this project has already paid for once (one unmapped enum word aborting every
 * decision in the system), and a gate that cannot time out is that same failure
 * wearing a safety hat.
 *
 * The cap counts the frames' sim clock, so the derivation holds only while the
 * arm plays every sim second it is given, which it does at any frame rate
 * (roboticService.playArmSession). Until 2026-10-21 it did not: stepped once a
 * frame, the arm lost time on slow frames while this clock did not, and at 12
 * sim-s a frame the cap ran out with the arm still folding.
 *
 * 'charging' IS EXCLUDED FROM THIS CLOCK, and that exclusion is the whole
 * founder rule rather than a loophole: the hold lasts as long as the charge
 * lasts, so it ends on a STATE and never on a duration. A twenty-minute charge
 * must not age out into "you may drive off with the connector in". The moment
 * OTTO-Q stops calling the car 'charging' the phase leaves 'charging' and this
 * clock starts, which is exactly when a bound is wanted.
 */
export const HOLD_CAP_S = 60;

/** The charge arm counts as still for the cleaning arm's doors only after this long in one place, sim seconds. */
export const ARM_SETTLE_S = 1;

/** What the depot says is true at one arm-served stall, this step. */
export interface ArmStallInput {
  /** RENDERER stall id. */
  stallId: string;
  /** Renderer stall TYPE. Only 'dcfc' carries an arm — stallHasArm decides, not this file. */
  stallType: string | null | undefined;
  /** The vehicle physically in this stall, or null when it is empty. */
  vehicleId: string | null;
  /**
   * OTTO-Q says this vehicle is taking current here — i.e. its published roster
   * status is 'charging'. THE SAME FACT ChargingArm reads off the roster, which
   * is what keeps the two evaluations in step.
   */
  chargingState: boolean;
  /**
   * The car is physically parked: it has a published service window. Required to
   * START a mate (an arm reaching into a stall a car is still taxiing toward is
   * the invented picture the renderer must never draw), NOT to continue one.
   */
  parked: boolean;
  /** Seconds of demate still owed per OTTO-Q's robotic tether, or null when none. */
  tetherRemainingS: number | null;
  /** The stall's OTTO-CLEAN ARM is not home (cleanGate.busy). See armSessionInput. */
  cleanBusy?: boolean;
  /** The stall's OTTO-CLEAN ARM is moving over or beside the car (cleanGate.blocksMate). */
  cleanBlocksMate?: boolean;
  /** The twin reports the stall's charger Faulted. See armSessionInput: the arm lets go at once. */
  chargerFaulted?: boolean;
  /** A door on the charger's flank of the car is not shut (cleanGate.portDoorsOpen). See armSessionInput. */
  cleanPortDoorsOpen?: boolean;
  /** The served car's inlet as the twin says it, and the stall's facing sign: the gate solves the same mate the
   *  views do, to know where the base is. Absent or null: a car with no published port (no base travel). */
  port?: TwinPort | null;
  /** The fleet model the car is drawn as (vehiclePort.vehicleDrawnAs): its inlet is on that body's skin. */
  drawnAs?: FleetModelKey | null;
  toward?: 1 | -1;
  /** The base's home on its rail while this car is in the stall, metres in the arm's slide (0: the rail's middle). */
  parkSlideM?: number;
}

interface StallState {
  session: ArmSession;
  /** the gate's own play of the mate's five stops (mateSequence.ts): where the base and the head are */
  seq: MateSeq;
  mate: ArmMate | null;
  parkSlideM: number;
  /** sim seconds the machine has been in its present state: an interlock reads a state only once it has settled */
  state: ChargeArmState;
  stateForS: number;
  /** true while this stall is refusing to release its car */
  held: boolean;
  /** consecutive SIM seconds spent held in a TRANSIENT phase — the cap's clock.
   *  Zero while the arm is 'charging', which is open-ended by design. */
  heldForS: number;
}

/**
 * Per-stall arm sessions, and the movement answer derived from them.
 *
 * Owned by TwinMotionDriver (one instance), stepped once per motion tick against
 * the sim clock.
 */
export class ArmGate {
  private stalls = new Map<string, StallState>();

  /**
   * Advance every arm-served stall by `simDt` sim seconds.
   *
   * `inputs` must cover every stall that could be holding a car — INCLUDING
   * stalls whose car has just been dropped from the snapshot. A stall that stops
   * appearing entirely is treated as gone and its session is dropped; that is
   * safe because a dropped stall can no longer be consulted about a car.
   */
  step(simDt: number, inputs: Iterable<ArmStallInput>): void {
    const dt = armElapsedS(simDt);
    const seen = new Set<string>();

    for (const input of inputs) {
      if (!stallHasArm(input.stallType)) continue; // no arm here — nothing to gate
      seen.add(input.stallId);
      const prev = this.stalls.get(input.stallId);
      const before = prev?.session ?? IDLE_SESSION;

      // EXACTLY ChargingArm's frame: one function, playArmSession, which both call. It
      // plays the frame's sim time in small steps, each composing its input with
      // armSessionInput: the window proves the car is parked and opens the mate; once the
      // arm is committed the window may vanish (a re-plan drops the dwell leg) without
      // yanking the connector out of the car; and the stall's cleaning arm and this one
      // never move beside the car at once.
      const session = playArmSession(before, dt, input);

      // TWO AUTHORITIES, EITHER OF WHICH MAY HOLD.
      //  · the arm's own phase — the renderer's half, and the thing that was missing;
      //  · OTTO-Q's robotic tether — the orchestrator saying the connector is still
      //    mechanically on the car. It is published per stall on stalls_status and
      //    already stops the ORCHESTRATOR moving the car; a motion gate that
      //    ignored it could still drive a car the backend has locked.
      // A hold from either is a hold. Absence of both is release.
      const held = input.tetherRemainingS !== null || !vehicleMayMove(session.phase);
      // The cap's clock runs only while the hold is TRANSIENT — see HOLD_CAP_S.
      const transient = held && session.phase !== "charging";
      const heldForS = transient ? (prev?.held ? prev.heldForS + dt : 0) : 0;

      // THE BASE AND THE HEAD, played here with the views' own function (mateSequence.stepMateSeq) on the sim
      // clock, so the interlock with the cleaning arm's doors knows when the machine is STILL and where. The views
      // draw their own play of the same function with the same inputs.
      const seq = prev?.seq ?? newMateSeq();
      const parkSlideM = input.parkSlideM ?? 0;
      // the port of the car the session serves, held after it has gone (the views' rule)
      let mate = prev?.mate ?? null;
      if (session.vehicleId && session.vehicleId === input.vehicleId) mate = input.port ? armMateFor(input.port, input.toward ?? -1, input.drawnAs) : null;
      let left = dt;
      do {
        const step = Math.min(left, ARM_SUBSTEP_S);
        left -= step;
        stepMateSeq(seq, session.phase, session.t, mate ? mate.target : null, mate, step, undefined, parkSlideM);
      } while (left > 1e-9);
      const state = chargeArmState(seq, session.phase, mate, parkSlideM);
      const stateForS = prev && prev.state === state ? prev.stateForS + dt : 0;
      this.stalls.set(input.stallId, { session, held, heldForS, seq, mate, parkSlideM, state, stateForS });
    }

    for (const id of this.stalls.keys()) if (!seen.has(id)) this.stalls.delete(id);
  }

  /**
   * May a car sitting in this stall physically begin to move?
   *
   * TOTAL over every string. A stall with no session — no arm, never engaged, or
   * simply not known to this gate — answers TRUE. See the fail-safe note at the
   * top of the file: absence of an arm is not a reason to freeze a car.
   */
  mayMove(stallId: string | null | undefined): boolean {
    if (!stallId) return true;
    const s = this.stalls.get(stallId);
    if (!s) return true;
    if (!s.held) return true;
    return s.heldForS >= HOLD_CAP_S; // bounded: a wedged signal must not deadlock
  }

  /** The arm's phase at this stall, or null when this gate is not tracking it. */
  phase(stallId: string | null | undefined): ArmPhase | null {
    if (!stallId) return null;
    return this.stalls.get(stallId)?.session.phase ?? null;
  }

  /** The arm's whole session at this stall, or null when this gate is not tracking it. */
  session(stallId: string | null | undefined): ArmSession | null {
    if (!stallId) return null;
    return this.stalls.get(stallId)?.session ?? null;
  }

  /**
   * What the charge arm at this stall is doing, for the cleaning arm's interlock: 'stowed' or 'latched' only once
   * it has been still there for ARM_SETTLE_S (the views play the same sequence a frame or two apart), else
   * 'moving'. A stall this gate does not track has no arm at work: 'stowed'.
   */
  armState(stallId: string | null | undefined): ChargeArmState {
    const s = stallId ? this.stalls.get(stallId) : undefined;
    if (!s) return "stowed";
    return s.state !== "moving" && s.stateForS < ARM_SETTLE_S ? "moving" : s.state;
  }

  /** The gate's play of the machine at this stall: its base, its head, its drawn joints and the mate it serves
   *  (for the tests and the operator trace). Read only. */
  machineAt(stallId: string | null | undefined): { seq: Readonly<MateSeq>; mate: ArmMate | null; state: ChargeArmState } | null {
    const s = stallId ? this.stalls.get(stallId) : undefined;
    return s ? { seq: s.seq, mate: s.mate, state: s.state } : null;
  }

  /** Sim seconds this stall has been holding its car. 0 when it is not holding. */
  heldFor(stallId: string | null | undefined): number {
    if (!stallId) return 0;
    const s = this.stalls.get(stallId);
    return s?.held ? s.heldForS : 0;
  }

  /** Stalls currently refusing to release their car — for the operator trace. */
  holding(): string[] {
    const out: string[] = [];
    for (const [id, s] of this.stalls) if (s.held && s.heldForS < HOLD_CAP_S) out.push(id);
    return out;
  }

  clear(): void {
    this.stalls.clear();
  }
}
