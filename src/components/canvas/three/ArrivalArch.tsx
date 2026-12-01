import { useMemo } from 'react';
import * as THREE from 'three';
import { ARRIVAL_ARCH } from '@/lib/sitePlan';
import { StaticBatch } from './staticBatch';
import { darkSteel, galvanizedSteel, ledPanel, officeGlass, rubberBlack, safetyYellowPaint } from './buildingSkin';

/**
 * THE ARRIVAL INSPECTION ARCH (sitePlan.ARRIVAL_ARCH; docs/ROBOT-VISION.md section 3).
 *
 * A drive-through arch over the inbound lane, inside the gate. Every arriving car passes under it straight and slow,
 * and its cameras photograph the body all round. Under it, flush in the road, the underbody unit and the tire units.
 *   - 2 legs, galvanised, with yellow bump guards at their feet;
 *   - on each leg's inner face a light bar and 3 camera pods, low, middle and high;
 *   - under the beam, 3 camera pods looking down at the roof and its sensors;
 *   - in the road: a dark plate across the lane with a glass slot (the underbody unit), and 2 ramps at the wheel tracks
 *     (the tire units).
 * It draws what the site plan holds and decides nothing. Nothing in it moves.
 */
export function ArrivalArch() {
  const geos = useMemo(() => buildArch(), []);
  const mats = useMemo<Record<string, THREE.Material>>(() => ({
    steel: galvanizedSteel(), dark: darkSteel(), glass: officeGlass(), light: ledPanel(1.6), rubber: rubberBlack(), yellow: safetyYellowPaint(),
  }), []);
  return (
    <group name="arrivalArch">
      {[...geos.entries()].map(([k, g]) => (
        <mesh key={k} geometry={g} material={mats[k]} castShadow={k !== 'light' && k !== 'glass'} receiveShadow />
      ))}
    </group>
  );
}

export function buildArch(): Map<string, THREE.BufferGeometry> {
  const a = ARRIVAL_ARCH;
  const b = new StaticBatch();
  const y0 = a.cy - a.depth / 2, y1 = a.cy + a.depth / 2;
  const xw0 = a.cx - a.clear / 2 - a.leg, xw1 = a.cx - a.clear / 2;      // the west leg
  const xe0 = a.cx + a.clear / 2, xe1 = a.cx + a.clear / 2 + a.leg;      // the east leg
  // ── the legs and the beam ──
  b.planBox('steel', { x0: xw0, x1: xw1, y0, y1 }, 0, a.top);
  b.planBox('steel', { x0: xe0, x1: xe1, y0, y1 }, 0, a.top);
  b.planBox('steel', { x0: xw0, x1: xe1, y0, y1 }, a.head, a.top);
  // bump guards at the feet
  for (const [x0, x1] of [[xw0 - 0.1, xw1 + 0.1], [xe0 - 0.1, xe1 + 0.1]]) b.planBox('yellow', { x0, x1, y0: y0 - 0.1, y1: y1 + 0.1 }, 0, 1.6);
  // ── on each leg's inner face: a light bar and 3 camera pods ──
  for (const [face, dir] of [[xw1, 1], [xe0, -1]] as const) {
    const out = (n: number, f: number) => ({ x0: Math.min(face + dir * n, face + dir * f), x1: Math.max(face + dir * n, face + dir * f) });
    b.planBox('light', { ...out(0, 0.12), y0: y0 + 0.15, y1: y0 + 0.45 }, 1.0, a.head - 0.4);
    for (const h of [1.3, 3.0, 4.8]) {
      b.planBox('dark', { ...out(0, 0.45), y0: a.cy - 0.1, y1: a.cy + 0.5 }, h, h + 0.6);
      b.planBox('glass', { ...out(0.45, 0.5), y0: a.cy, y1: a.cy + 0.4 }, h + 0.1, h + 0.5);
    }
  }
  // ── under the beam: 3 camera pods looking down ──
  for (const x of [a.cx - 2.4, a.cx, a.cx + 2.4]) {
    b.planBox('dark', { x0: x - 0.35, x1: x + 0.35, y0: a.cy - 0.3, y1: a.cy + 0.3 }, a.head - 0.45, a.head);
    b.planBox('glass', { x0: x - 0.25, x1: x + 0.25, y0: a.cy - 0.2, y1: a.cy + 0.2 }, a.head - 0.5, a.head - 0.45);
  }
  // ── in the road: the underbody unit across the lane, the tire units at the wheel tracks ──
  const ux0 = xw1 + 0.3, ux1 = xe0 - 0.3;
  b.planBox('dark', { x0: ux0, x1: ux1, y0: a.cy - 0.6, y1: a.cy + 0.6 }, 0, 0.04);
  b.planBox('glass', { x0: ux0 + 0.3, x1: ux1 - 0.3, y0: a.cy - 0.15, y1: a.cy + 0.15 }, 0.04, 0.05);
  for (const dx of [-1.7, 1.7]) {
    b.planBox('rubber', { x0: a.cx + dx - 0.8, x1: a.cx + dx + 0.8, y0: a.cy + 0.9, y1: a.cy + 0.9 + a.plate }, 0, 0.08);
  }
  return b.build();
}
