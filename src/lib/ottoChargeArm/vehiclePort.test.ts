// vehiclePort.test.ts — the arm's answer for a car is worked out once and shared: the same facts give the same object, other
// facts another one, and the machine that plays it leaves it as it found it.
import { describe, expect, it } from 'vitest';
import { FLEET_SPECS } from '@/lib/fleetModels';
import { mateTarget } from '@/lib/fleetModels/ports';
import type { ArmPhase } from './armStateMachine';
import { solveMate } from './mateSolver';
import { newMateSeq, stepMateSeq } from './mateSequence';
import { armMateFor, mateTargetOf, type TwinPort } from './vehiclePort';

/** The port the twin publishes for a fleet model (the model's own inlet, in the twin's words). */
function portOf(key: string): TwinPort {
  const t = mateTarget(FLEET_SPECS.find((s) => s.key === key)!)!;
  return {
    profile: key, face: t.face, along_m: t.alongM, height_m: t.heightM, lateral_m: t.lateralM, connector: t.connector,
    either_side: t.presentsEitherSide, assumed: false, length_m: t.lengthM, width_m: t.widthM,
  };
}

describe('armMateFor keeps its answer', () => {
  it('gives the same answer for the same facts, from two cars', () => {
    const a = armMateFor(portOf('tesla_cybercab'), 1, 'tesla_cybercab');
    const b = armMateFor({ ...portOf('tesla_cybercab') }, 1, 'tesla_cybercab');
    expect(b).toBe(a);
    expect(a.mate).toEqual(solveMate(mateTargetOf(portOf('tesla_cybercab'), 'tesla_cybercab'), true));
  });

  it('gives another answer for the other side, another port and another body', () => {
    const p = portOf('waymo_ojai');
    const a = armMateFor(p, -1, 'waymo_ojai');
    expect(armMateFor(p, 1, 'waymo_ojai')).not.toBe(a);
    expect(armMateFor({ ...p, along_m: p.along_m + 0.1 }, -1, 'waymo_ojai')).not.toBe(a);
    expect(armMateFor(p, -1, null)).not.toBe(a);
    expect(armMateFor(p, -1, 'waymo_ojai')).toBe(a);
  });

  it('is left as it was by a whole charge, so the next arm gets the same machine', () => {
    for (const [key, toward] of [['tesla_cybercab', 1], ['zoox_robotaxi', -1]] as const) {
      const m = armMateFor(portOf(key), toward, key);
      const before = structuredClone(m);
      const s = newMateSeq();
      const phases: ArmPhase[] = ['unstow', 'approach', 'align', 'insert', 'latch', 'charging', 'unlatch', 'extract', 'retract'];
      for (const phase of phases) for (let i = 0; i < 120; i++) stepMateSeq(s, phase, Math.min(1, i / 60), m.target, m, 0.05);
      expect(m).toEqual(before);
      expect(armMateFor(portOf(key), toward, key)).toBe(m);
    }
  });

  it('keeps no more than it needs when every car has a port of its own', () => {
    const p = portOf('waymo_ojai');
    const first = armMateFor({ ...p, along_m: 1 }, -1, null);
    for (let i = 0; i < 300; i++) armMateFor({ ...p, along_m: 1 + (i + 1) / 1000 }, -1, null);
    // forgotten and worked out again, to the same answer
    expect(armMateFor({ ...p, along_m: 1 }, -1, null)).toEqual(first);
  });
});
