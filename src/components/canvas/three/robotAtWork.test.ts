import { describe, expect, it } from 'vitest';
import { IDLE_TIRE, type TireSession } from '@/lib/ottoTire/tireSession';
import { armAtWork, atWorkRank, cleanAtWork, tireAtWork, washAtWork } from './robotAtWork';

describe('what a station\'s machine is doing, as a camera cares', () => {
  it('the charge arm: moving from its first move to the port to its last move home, holding while it charges', () => {
    for (const p of ['unstow', 'approach', 'align', 'insert', 'latch', 'unlatch', 'extract', 'retract'] as const) {
      expect(armAtWork({ phase: p }), p).toBe('moving');
    }
    expect(armAtWork({ phase: 'charging' })).toBe('holding');
    for (const p of ['stowed', 'clear', 'fault'] as const) expect(armAtWork({ phase: p }), p).toBe('idle');
  });

  it('the clean arm moves in every phase off home', () => {
    expect(cleanAtWork({ phase: 'home' })).toBe('idle');
    expect(cleanAtWork({ phase: 'doors_open' })).toBe('moving');
    expect(cleanAtWork({ phase: 'return' })).toBe('moving');
  });

  it('the wash machine holds still while the car settles, while the cabin is cleaned and when it is done', () => {
    expect(washAtWork({ phase: 'home' })).toBe('idle');
    for (const p of ['settle', 'cabin_hold', 'done'] as const) expect(washAtWork({ phase: p }), p).toBe('holding');
    for (const p of ['soak', 'wash_1', 'rinse', 'dry_2', 'wipe_roof', 'retract', 'return'] as const) expect(washAtWork({ phase: p }), p).toBe('moving');
  });

  it('the tire machine: at home idle, going home moving, and still (holding) while its nut runners work', () => {
    expect(tireAtWork(IDLE_TIRE)).toBe('idle');
    const going: TireSession = { ...IDLE_TIRE, phase: 'finishing', vehicleId: 'c', job: 'replacement', from: null, secureTo: null };
    expect(tireAtWork(going)).toBe('moving');
    // walk a replacement program and read each step: the still steps hold, every other step moves
    const seen = new Map<string, string>();
    for (let t = 0; t < 2000; t += 1) {
      const s: TireSession = { ...IDLE_TIRE, phase: 'working', vehicleId: 'c', job: 'replacement', model: null, t, rate: 1 };
      const r = tireAtWork(s);
      seen.set(r, r);
    }
    expect([...seen.keys()].sort()).toEqual(['holding', 'moving']);
  });

  it('ranks a moving machine first and an idle one last', () => {
    expect([atWorkRank('moving'), atWorkRank('holding'), atWorkRank(undefined), atWorkRank('idle')]).toEqual([0, 1, 1, 2]);
  });
});
