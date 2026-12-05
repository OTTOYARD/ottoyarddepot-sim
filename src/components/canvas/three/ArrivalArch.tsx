import { useMemo } from 'react';
import * as THREE from 'three';
import { ARRIVAL_ARCH, ARRIVAL_ARCH_UNITS as U, EXIT_ARCH, GATE_ARCH_TRAVEL, gateArchPedestal, type GateArchGeom } from '@/lib/sitePlan';
import { StaticBatch } from './staticBatch';
import { DECK_Y } from './coordUtils';
import { archInner, archShell, hazardBand, ledPanel, officeGlass, safetyYellowPaint, statusLamp, treadPlate } from './buildingSkin';

/**
 * THE ARRIVAL INSPECTION ARCH (sitePlan.ARRIVAL_ARCH; docs/ROBOT-VISION.md section 3).
 *
 * A drive-through arch over the inbound lane, inside the gate. Every arriving car passes under it straight and slow,
 * and its cameras photograph the body all round. In the road, the underbody unit and the tire units.
 * Drawn as a bought machine (these come from a maker as body, underbody and tire units), not as structural steel:
 *   - a light-grey powder-coated shell, its inner faces graphite, a hazard band round each foot;
 *   - on each inner face 2 full-height light strips and a column of 4 camera windows between them;
 *   - under the beam a light strip and 3 camera windows looking down at the roof and its sensors;
 *   - on the east leg's top, its status lamp;
 *   - in the road, where every recorded car drives straight: the underbody unit across the lane under the arch, and
 *     a tire plate at each wheel track just past it, each tread plate with yellow edges, raised 3 to 4 cm;
 *   - south of the west leg, its pedestal: the arch's computer, network switch and supply (siteArch.ts), its door on
 *     the west face, away from the lane.
 * It draws what the site plan holds and decides nothing. Nothing in it moves. Its legs' footprint is the structure
 * plan's (gateArchSolids), so the clearance tests hold the drawn arch.
 *
 * THE EXIT ARCH (sitePlan.EXIT_ARCH, 2026-12-04) is the same machine over the outbound lane inside the west gate. Cars go
 * through it south, so its tire plates lie south of it, the way the car goes on. Its pedestal stands south of the east leg,
 * clear of the cars that turn east for the gate, its door on the east face; everything else is drawn the same.
 */
export function ArrivalArch() {
  return <GateArch arch={ARRIVAL_ARCH} travel={GATE_ARCH_TRAVEL.arrival} name="arrivalArch" />;
}

/** The exit inspection arch over the outbound lane inside the west gate (sitePlan.EXIT_ARCH). */
export function ExitArch() {
  return <GateArch arch={EXIT_ARCH} travel={GATE_ARCH_TRAVEL.exit} name="exitArch" />;
}

function GateArch({ arch, travel, name }: { arch: GateArchGeom; travel: 'north' | 'south'; name: string }) {
  const geos = useMemo(() => buildArch(arch, travel), [arch, travel]);
  const mats = useMemo<Record<string, THREE.Material>>(() => ({
    shell: archShell(), inner: archInner(), glass: officeGlass(), light: ledPanel(1.6), hazard: hazardBand(),
    plate: treadPlate(), yellow: safetyYellowPaint(), lamp: statusLamp('#35d07f'),
  }), []);
  return (
    <group name={name}>
      {[...geos.entries()].map(([k, g]) => (
        <mesh key={k} geometry={g} material={mats[k]} castShadow={k === 'shell' || k === 'inner'} receiveShadow />
      ))}
    </group>
  );
}

export function buildArch(a: GateArchGeom = ARRIVAL_ARCH, travel: 'north' | 'south' = 'north'): Map<string, THREE.BufferGeometry> {
  const b = new StaticBatch();
  const y0 = a.cy - a.depth / 2, y1 = a.cy + a.depth / 2;
  const xw0 = a.cx - a.clear / 2 - a.leg, xw1 = a.cx - a.clear / 2;      // the west leg
  const xe0 = a.cx + a.clear / 2, xe1 = a.cx + a.clear / 2 + a.leg;      // the east leg
  const IN = 0.06;                                                       // the inner panel's thickness
  const D = DECK_Y;                                                      // the lot's surface: what stands on it starts here
  const HEAD = D + a.head, TOP = D + a.top;                              // its clear height and its top, over the deck
  // ── the shell: legs and beam, their inner faces graphite ──
  b.planBox('shell', { x0: xw0, x1: xw1 - IN, y0, y1 }, 0, TOP);
  b.planBox('shell', { x0: xe0 + IN, x1: xe1, y0, y1 }, 0, TOP);
  b.planBox('shell', { x0: xw0, x1: xe1, y0, y1 }, HEAD + IN, TOP);
  b.planBox('inner', { x0: xw1 - IN, x1: xw1, y0, y1 }, 0, HEAD + IN);
  b.planBox('inner', { x0: xe0, x1: xe0 + IN, y0, y1 }, 0, HEAD + IN);
  b.planBox('inner', { x0: xw1, x1: xe0, y0, y1 }, HEAD, HEAD + IN);
  // a hazard band round each foot, 0.48 m above the deck, just proud of the shell
  for (const [x0, x1] of [[xw0, xw1], [xe0, xe1]]) b.planBox('hazard', { x0: x0 - 0.04, x1: x1 + 0.04, y0: y0 - 0.04, y1: y1 + 0.04 }, 0, D + 1.0);
  // ── each inner face: 2 light strips, a column of 4 camera windows between them ──
  for (const [face, dir] of [[xw1, 1], [xe0, -1]] as const) {
    const out = (n: number, f: number) => ({ x0: Math.min(face + dir * n, face + dir * f), x1: Math.max(face + dir * n, face + dir * f) });
    for (const [s0, s1] of [[y0 + 0.12, y0 + 0.32], [y1 - 0.32, y1 - 0.12]]) b.planBox('light', { ...out(0, 0.05), y0: s0, y1: s1 }, D + 1.1, HEAD - 0.3);
    for (const h of U.sideU.map((u) => D + u - 0.25)) b.planBox('glass', { ...out(0, 0.05), y0: a.cy - 0.25, y1: a.cy + 0.25 }, h, h + 0.5);
  }
  // ── under the beam: a light strip across, and 3 camera windows looking down ──
  b.planBox('light', { x0: xw1 + 0.3, x1: xe0 - 0.3, y0: y0 + 0.15, y1: y0 + 0.35 }, HEAD - 0.05, HEAD);
  for (const x of U.roofXU.map((u) => a.cx + u)) b.planBox('glass', { x0: x - 0.3, x1: x + 0.3, y0: a.cy - 0.1, y1: a.cy + 0.4 }, HEAD - 0.05, HEAD);
  // ── the status lamp on the east leg's top ──
  b.planBox('lamp', { x0: xe0 + 0.3, x1: xe1 - 0.3, y0: a.cy - 0.25, y1: a.cy + 0.25 }, TOP, TOP + 0.35);
  // ── in the road, where every recorded car drives straight: the underbody unit under the arch, the tire plates just
  //    past it at the wheel tracks, the way the car goes on ──
  const ux0 = xw1 + 0.3, ux1 = xe0 - 0.3;
  const uy0 = a.cy - 0.6, uy1 = a.cy + 0.6;                              // the underbody unit, 0.57 m along the lane
  b.planBox('plate', { x0: ux0, x1: ux1, y0: uy0, y1: uy1 }, D - 0.02, D + 0.08);
  b.planBox('glass', { x0: xw1 + U.slotInsetU, x1: xe0 - U.slotInsetU, y0: a.cy - 0.12, y1: a.cy + 0.12 }, D + 0.08, D + 0.085);
  for (const yy of [uy0, uy1 - 0.12]) b.planBox('yellow', { x0: ux0, x1: ux1, y0: yy, y1: yy + 0.12 }, D + 0.08, D + 0.085);
  const [t0, t1] = travel === 'north' ? [y0 - 0.3 - a.plate, y0 - 0.3] : [y1 + 0.3, y1 + 0.3 + a.plate];
  const hw = U.tireWU / 2;
  for (const dx of [-U.tireDxU, U.tireDxU]) {
    b.planBox('plate', { x0: a.cx + dx - hw, x1: a.cx + dx + hw, y0: t0, y1: t1 }, D - 0.02, D + 0.06);
    for (const xx of [a.cx + dx - hw, a.cx + dx + hw - 0.12]) b.planBox('yellow', { x0: xx, x1: xx + 0.12, y0: t0, y1: t1 }, D + 0.06, D + 0.065);
  }
  // ── the pedestal, south of its leg (sitePlan.gateArchPedestal), its door on the face away from the lane ──
  const p = gateArchPedestal(a);
  const door = a.pedestal === 'east' ? { x0: p.x1, x1: p.x1 + 0.04 } : { x0: p.x0 - 0.04, x1: p.x0 };
  b.planBox('shell', { x0: p.x0, x1: p.x1, y0: p.y0, y1: p.y1 }, 0, D + p.h);
  b.planBox('inner', { ...door, y0: p.y0 + 0.12, y1: p.y1 - 0.12 }, D + 0.3, D + p.h - 0.25);
  // its vent band on the face toward the gate, and a graphite cap, so it reads as its own cabinet beside the leg
  b.planBox('inner', { x0: p.x0 + 0.1, x1: p.x1 - 0.1, y0: p.y1, y1: p.y1 + 0.03 }, D + p.h - 0.9, D + p.h - 0.35);
  b.planBox('inner', { x0: p.x0 - 0.03, x1: p.x1 + 0.03, y0: p.y0 - 0.03, y1: p.y1 + 0.03 }, D + p.h, D + p.h + 0.08);
  b.planBox('hazard', { x0: p.x0 - 0.04, x1: p.x1 + 0.04, y0: p.y0 - 0.04, y1: p.y1 + 0.04 }, 0, D + 1.0);
  return b.build();
}
