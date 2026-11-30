import { useMemo } from 'react';
import * as THREE from 'three';
import { CANOPIES } from '@/lib/sitePlan';
import {
  hallDoors, hallRect, hallWallRuns, HALL_DOOR_HEIGHT, HALL_SIDE_SETOUT, HALL_WALL_T, type HallDoor,
} from '@/lib/structurePlan';
import { StaticBatch } from './staticBatch';
import { wallSilver, doorSlats, galvanizedSteel, hazardBand, hallDaylightPanel } from './buildingSkin';

/**
 * THE CHARGING HALLS: each canopy's walls and stall doors (structurePlan.hallWallSolids, hallDoors).
 *
 * Chase, 2026-11-30: "some type of metal building, almost like large storage units, where garage doors can be lifted
 * automatically when a vehicle arrives for its service." Each canopy keeps its roof, its steel and everything under it
 * (SolarCanopy), and gains 4 walls set out past its roof edges (structurePlan.hallRect: an arm's rail bed and a charger
 * cabinet reach past the roof edge) with one roll-up door for each stall.
 *   - A metal roof strip carries the roof from the canopy's edge out to the walls, and 1.5 m past each side wall as an
 *     awning over the doors.
 *   - Up to the doors' head: ribbed metal panel, between the doors and on the 2 end walls.
 *   - Over the doors' head, up to the roof: translucent daylight panels. A real metal building has them for daylight.
 *     Here they also keep the cleaning arms under the roof in view from the yard.
 *   - Each door: a coil hood over its opening, a guide down each jamb with a hazard-banded guard, and its curtain.
 * This draws what the structure plan holds and decides nothing. `shut` names the doors that are down: the twin owns
 * each door's state, and until it publishes one every door is drawn up, as the doors stand in mild weather.
 */

const E = 10.5;    // eave height (SolarCanopy)
const R = 13;      // ridge height
const HEAD = HALL_DOOR_HEIGHT;
const T = HALL_WALL_T;

export function ChargeHall({ shut = [] }: { shut?: readonly string[] }) {
  const key = [...shut].sort().join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is shut's content
  const geos = useMemo(() => buildHalls(new Set(shut)), [key]);
  const mats = useMemo<Record<string, THREE.Material>>(() => ({
    panel: wallSilver(), slats: doorSlats(), steel: galvanizedSteel(), hazard: hazardBand(), daylight: hallDaylightPanel(),
  }), []);
  return (
    <group name="chargeHalls">
      {[...geos.entries()].map(([k, g]) => (
        <mesh key={k} geometry={g} material={mats[k]} castShadow={k !== 'daylight'} receiveShadow={k !== 'daylight'} renderOrder={k === 'daylight' ? 2 : 0} />
      ))}
    </group>
  );
}

const SIDE = HALL_SIDE_SETOUT;
const AWN = 1.5 / 0.4785;      // the awning past each side wall: 1.5 m
const LOW = E - 0.7;           // the roof strip's height at the side wall
const AWN_LOW = LOW - 0.6;     // and at the awning's edge

/** A gable end's daylight panel: from the doors' head up to the roof line, the whole width of the hall. */
function gable(wx: number, half: number, wz: number): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(-half - SIDE, HEAD); sh.lineTo(half + SIDE, HEAD); sh.lineTo(half + SIDE, LOW); sh.lineTo(half, E);
  sh.lineTo(0, R); sh.lineTo(-half, E); sh.lineTo(-half - SIDE, LOW); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: T, bevelEnabled: false });
  g.translate(wx, 0, wz - T / 2);
  return g;
}

/** A roof sheet 0.15u thick along a line of (x, height) points across the hall, from world z0 to z1. */
function roofSheet(wx: number, pts: [number, number][], z0: number, z1: number): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
  [...pts].reverse().forEach(([x, y]) => sh.lineTo(x, y + 0.15));
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: Math.abs(z1 - z0), bevelEnabled: false });
  g.translate(wx, 0, Math.min(z0, z1));
  return g;
}

export function buildHalls(shut: ReadonlySet<string>): Map<string, THREE.BufferGeometry> {
  const b = new StaticBatch();
  const doors = hallDoors();
  for (const c of CANOPIES) {
    const wx = 150 - c.cx;
    const h = hallRect(c);
    const half = c.w / 2;
    // ── the roof past the canopy's own: a strip down each side to the wall and on as an awning, and the gable roof
    //    carried over each end's set-out ──
    for (const sgn of [-1, 1]) {
      b.geometry('panel', roofSheet(wx, [[sgn * half, E], [sgn * (half + SIDE), LOW], [sgn * (half + SIDE + AWN), AWN_LOW]], 110 - h.y0, 110 - h.y1));
    }
    for (const [ya, yb] of [[h.y0, c.y], [c.y + c.h, h.y1]]) {
      b.geometry('panel', roofSheet(wx, [[-half, E], [0, R], [half, E]], 110 - ya, 110 - yb));
    }
    // ── the 2 end walls: panel to the doors' head, daylight panel above, to the roof line ──
    for (const y of [h.y0, h.y1 - T]) {
      b.planBox('panel', { x0: h.x0, x1: h.x1, y0: y, y1: y + T }, 0, HEAD);
      b.geometry('daylight', gable(wx, half, 110 - (y + T / 2)));
    }
    // ── the 2 side walls ──
    for (const side of ['W', 'E'] as const) {
      const x0 = side === 'W' ? h.x0 : h.x1 - T;
      const out = side === 'W' ? -1 : 1;             // plan x direction out of the hall
      for (const [a, z] of hallWallRuns(c, side, doors)) b.planBox('panel', { x0, x1: x0 + T, y0: a, y1: z }, 0, HEAD);
      // the head beam over every door, and the daylight band from it to the roof strip
      b.planBox('steel', { x0: x0 - 0.05, x1: x0 + T + 0.05, y0: h.y0, y1: h.y1 }, HEAD, HEAD + 0.5);
      b.planBox('daylight', { x0, x1: x0 + T, y0: h.y0 + T, y1: h.y1 - T }, HEAD + 0.5, LOW);
      for (const d of doors.filter((q) => q.canopy === c.id && q.side === side)) doorHardware(b, d, x0, out, shut.has(d.stallId));
    }
  }
  return b.build();
}

/** One stall door on the wall's outer face: hood, guides, jamb guards and the curtain (down, or rolled up). */
function doorHardware(b: StaticBatch, d: HallDoor, x0: number, out: number, shut: boolean) {
  const face = out < 0 ? x0 : x0 + T;                // the wall's outer face
  const band = (n: number, f: number) => ({ x0: Math.min(face + out * n, face + out * f), x1: Math.max(face + out * n, face + out * f) });
  b.planBox('steel', { ...band(0, 0.9), y0: d.y0 - 0.45, y1: d.y1 + 0.45 }, HEAD + 0.05, HEAD + 1.1);     // coil hood
  for (const jy of [d.y0 - 0.2, d.y1 + 0.2]) {
    b.planBox('steel', { ...band(0, 0.35), y0: jy - 0.2, y1: jy + 0.2 }, 0, HEAD + 0.1);                  // guide
    b.planBox('hazard', { ...band(0.35, 0.62), y0: jy - 0.22, y1: jy + 0.22 }, 0, 1.9);                    // jamb guard
  }
  const cur = band(0.05, 0.2);
  b.planBox('slats', { ...cur, y0: d.y0, y1: d.y1 }, shut ? 0.05 : HEAD - 0.9, HEAD);
  if (!shut) b.planBox('steel', { ...band(0.02, 0.24), y0: d.y0, y1: d.y1 }, HEAD - 1.0, HEAD - 0.9);      // bottom bar
}
