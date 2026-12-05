// The two gate arches (sitePlan.ARRIVAL_ARCH and EXIT_ARCH, 2026-12-04): one machine at each gate.
import { describe, expect, it } from 'vitest';
import {
  ARRIVAL_ARCH, EGRESS, EXIT_ARCH, GATE_ARCH_TRAVEL, GATE_W, INGRESS, SOUTH_LANE_Y, exitArchPedestal, gateArchPedestal,
} from './sitePlan';
import { allStructureSolids, exitArchSolids } from './structurePlan';

describe('the gate arches', () => {
  it('are the same machine: the exit arch has the arrival arch\'s section, so its camera coverage carries over', () => {
    for (const k of ['clear', 'leg', 'depth', 'head', 'top', 'plate'] as const) expect(EXIT_ARCH[k], k).toBe(ARRIVAL_ARCH[k]);
  });

  it('stand inside their own gate: the arrival arch over the inbound lane at the east gate, the exit arch at the west', () => {
    expect(Math.abs(ARRIVAL_ARCH.cx - INGRESS.x)).toBeLessThan(GATE_W / 2);
    expect(Math.abs(EXIT_ARCH.cx - EGRESS.x)).toBeLessThan(GATE_W / 2);
    for (const a of [ARRIVAL_ARCH, EXIT_ARCH]) {
      expect(a.cy - a.depth / 2).toBeGreaterThan(SOUTH_LANE_Y);
      expect(gateArchPedestal(a).y1).toBeLessThan(EGRESS.y);
    }
    expect(GATE_ARCH_TRAVEL).toEqual({ arrival: 'north', exit: 'south' });
  });

  it('holds the exit arch\'s pedestal south of its east leg, clear of the cars turning east past it, no further into the lane than the leg, under its head', () => {
    const p = exitArchPedestal();
    expect(EXIT_ARCH.pedestal).toBe('east');
    expect(p.x0).toBeGreaterThanOrEqual(EXIT_ARCH.cx + EXIT_ARCH.clear / 2);
    expect(p.x1).toBeLessThanOrEqual(EXIT_ARCH.cx + EXIT_ARCH.clear / 2 + EXIT_ARCH.leg);
    expect(p.y0).toBeGreaterThan(EXIT_ARCH.cy + EXIT_ARCH.depth / 2);
    expect(p.h).toBeLessThan(EXIT_ARCH.head);
    // the arrival arch's stays south of its west leg
    expect(gateArchPedestal(ARRIVAL_ARCH).x1).toBe(ARRIVAL_ARCH.cx - ARRIVAL_ARCH.clear / 2);
  });

  it('puts the exit arch\'s legs and pedestal in the set every car is held clear of', () => {
    const kinds = allStructureSolids().map((s) => s.kind);
    for (const k of exitArchSolids()) expect(kinds).toContain(k.kind);
    expect(exitArchSolids().map((k) => k.kind)).toEqual(['exit-arch-leg-west', 'exit-arch-leg-east', 'exit-arch-pedestal']);
  });
});
