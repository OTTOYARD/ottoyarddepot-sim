import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CANOPIES } from '@/lib/sitePlan';
import {
  cabinetBackScanners, hallDoors, hallRect, hallWallRuns, rowEndScanners, HALL_DOOR_HEIGHT, HALL_SIDE_SETOUT, HALL_WALL_T, ROW_END_POST_HALF, type HallDoor,
} from '@/lib/structurePlan';
import { StaticBatch } from './staticBatch';
import { twinMotionDriver } from '@/engine/TwinMotionDriver';
import { doorShut, type DoorLine } from '@/engine/motion/hallDoorGate';
import { hallPanel, hallCurtain, galvanizedSteel, hazardBand, hallDaylightPanel } from './buildingSkin';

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
 *   - Each row-end scanner on its post (structurePlan.rowEndScanners), and each cabinet-back scanner's head
 *     (structurePlan.cabinetBackScanners).
 * This draws what the structure plan holds and decides nothing. The curtains move, so they are their own component
 * (HallDoorCurtains, below).
 */

const E = 10.5;    // eave height (SolarCanopy)
const R = 13;      // ridge height
const HEAD = HALL_DOOR_HEIGHT;
const T = HALL_WALL_T;

export function ChargeHall({ build }: { build: string }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `build` names the charger build the doors are read from
  const geos = useMemo(() => buildHalls(), [build]);
  const mats = useMemo<Record<string, THREE.Material>>(() => ({
    panel: hallPanel(), steel: galvanizedSteel(), hazard: hazardBand(), daylight: hallDaylightPanel(),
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

export function buildHalls(): Map<string, THREE.BufferGeometry> {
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
      for (const d of doors.filter((q) => q.canopy === c.id && q.side === side)) doorHardware(b, d, x0, out);
    }
  }
  // ── the row-end scanners: a 0.9 m post inside the hall, the scanner's head on it at knee height ──
  for (const q of rowEndScanners()) {
    const p = ROW_END_POST_HALF;
    b.planBox('steel', { x0: q.x - p, x1: q.x + p, y0: q.y - p, y1: q.y + p }, 0, 0.55);
    b.planBox('hazard', { x0: q.x - p * 1.15, x1: q.x + p * 1.15, y0: q.y - p * 1.15, y1: q.y + p * 1.15 }, 0.55, 0.9);   // the scanner's head, 0.26 to 0.43 m
    b.planBox('steel', { x0: q.x - p * 0.5, x1: q.x + p * 0.5, y0: q.y - p * 0.5, y1: q.y + p * 0.5 }, 0.9, 1.9);        // the post above it, to 0.9 m
  }
  // ── the cabinet-back scanners: a scanner head on the back of a charger cabinet, at knee height ──
  for (const q of cabinetBackScanners()) {
    const p = ROW_END_POST_HALF;
    b.planBox('hazard', { x0: q.x - p, x1: q.x + p, y0: q.y - p, y1: q.y + p }, 0.55, 0.9);
  }
  return b.build();
}

/** One stall door's fixed parts on the wall's outer face: the coil hood, the guides and the jamb guards. */
function doorHardware(b: StaticBatch, d: HallDoor, x0: number, out: number) {
  const face = out < 0 ? x0 : x0 + T;                // the wall's outer face
  const band = (n: number, f: number) => ({ x0: Math.min(face + out * n, face + out * f), x1: Math.max(face + out * n, face + out * f) });
  b.planBox('steel', { ...band(0, 0.9), y0: d.y0 - 0.45, y1: d.y1 + 0.45 }, HEAD + 0.05, HEAD + 1.1);     // coil hood
  for (const jy of [d.y0 - 0.2, d.y1 + 0.2]) {
    b.planBox('steel', { ...band(0, 0.35), y0: jy - 0.2, y1: jy + 0.2 }, 0, HEAD + 0.1);                  // guide
    b.planBox('hazard', { ...band(0.35, 0.62), y0: jy - 0.22, y1: jy + 0.22 }, 0, 1.9);                    // jamb guard
  }
}

// ─────────────────────────────────────────────────────────── the curtains ───
/** A door's curtain rolled up: this much of it shows under the hood (plan units). */
const ROLLED = 0.9;
/** Seconds a curtain takes up and down, on the wall clock: the door trade's high-speed class moves a 3.0 m door in
 *  about 4 s up and 5 s down (docs/CHARGE-HALL.md, issue 4). */
const UP_S = 4, DOWN_S = 5;
/** A stuck door's hazard band, across the foot of its curtain (plan units, 0.19 m). */
const STUCK_BAND = 0.4;

/**
 * THE STALL DOORS' CURTAINS, which move. The twin says whether the doors work or stand open (otto-q-core 0850); when
 * they work, a door is down unless a car needs it (hallDoorGate). This draws each curtain on its way to that state.
 * A door the twin reports stuck shut (0859) is down in any weather, and its bottom bar is drawn hazard-banded so it
 * reads as out of use from the yard. Mount it OUTSIDE StaticMerge: it changes each frame.
 */
export function HallDoorCurtains() {
  const lines = useMemo<DoorLine[]>(() => hallDoors().map((d) => ({ stallId: d.stallId, x: d.x, y0: d.y0, y1: d.y1, inward: d.side === 'W' ? 1 : -1 })), []);
  const mats = useMemo(() => ({ slats: hallCurtain(), steel: galvanizedSteel(), stuck: hazardBand() }), []);
  const box = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const curtains = useRef<(THREE.Mesh | null)[]>([]);
  const bars = useRef<(THREE.Mesh | null)[]>([]);
  const down = useRef<number[]>(lines.map(() => 0));       // 0 = rolled up, 1 = on the floor
  useFrame((_, frameDt) => {
    // a door's travel is a rate of the world: it runs at the playback speed (TwinMotionDriver.playbackSpeed)
    const dt = Math.min(frameDt, 0.25) * Math.max(1, twinMotionDriver.playbackSpeed());
    const mode = twinMotionDriver.hallDoorMode();
    const stuck = lines.map((d) => twinMotionDriver.hallDoorStuck(d.stallId));
    const cars = mode === 'working' || stuck.some(Boolean) ? twinMotionDriver.hallDoorCars() : [];
    lines.forEach((d, i) => {
      const want = doorShut(mode, d, cars, stuck[i]) ? 1 : 0;
      const f = down.current[i] + Math.sign(want - down.current[i]) * Math.min(Math.abs(want - down.current[i]), dt / (want ? DOWN_S : UP_S));
      down.current[i] = f;
      const h = ROLLED + (HEAD - 0.05 - ROLLED) * f;       // the curtain's drawn height
      const c = curtains.current[i], b = bars.current[i];
      if (c) { c.scale.y = h; c.position.y = HEAD - h / 2; }
      if (b) {
        // a stuck door: a hazard band across the curtain's foot, tall enough to read from the yard
        b.scale.y = stuck[i] ? STUCK_BAND : 0.1;
        b.position.y = stuck[i] ? HEAD - h + STUCK_BAND / 2 : HEAD - h - 0.05;
        const m = stuck[i] ? mats.stuck : mats.steel;
        if (b.material !== m) b.material = m;
      }
    });
  });
  return (
    <group name="hallDoorCurtains">
      {lines.map((d, i) => {
        const wx = 150 - (d.x - d.inward * 0.125), wz = 110 - (d.y0 + d.y1) / 2, w = d.y1 - d.y0;
        return (
          <group key={d.stallId}>
            <mesh ref={(m) => { curtains.current[i] = m; }} geometry={box} material={mats.slats} position={[wx, HEAD - ROLLED / 2, wz]} scale={[0.15, ROLLED, w]} castShadow />
            <mesh ref={(m) => { bars.current[i] = m; }} geometry={box} material={mats.steel} position={[wx, HEAD - ROLLED - 0.05, wz]} scale={[0.22, 0.1, w]} />
          </group>
        );
      })}
    </group>
  );
}

// ───────────────────────────────────────────────────────────── the cutaway ───
/** A hall's skin is drawn solid only from farther than this from every hall (plan units, 62 m) ... */
export const HALL_SOLID_BEYOND_U = 130;
/** ... and only while the camera looks down less than this (radians, 12 degrees). */
export const HALL_SOLID_BELOW_PITCH = (12 * Math.PI) / 180;
/** How much of a see-through wall, roof strip or door curtain still shows. */
export const HALL_XRAY_OPACITY = 0.14;

/** Is the halls' skin see-through for this camera? Solid only for a far, level view of the depot. */
export function hallSeeThrough(distToNearestHall: number, pitchBelowHorizon: number, wasOn: boolean): boolean {
  const k = wasOn ? 1.08 : 1;                           // hysteresis: it does not flicker at the edge
  return distToNearestHall < HALL_SOLID_BEYOND_U * k || pitchBelowHorizon > HALL_SOLID_BELOW_PITCH / k;
}

/**
 * SEE INTO THE HALLS. Chase, 2026-11-30: "Make sure that the cut away or camera view allows clear sight of what is
 * occurring in the stalls." The halls' walls, roof strips and door curtains hide the cars and the robots, and the twin
 * is a proof surface (RoofXray says why). So they fade to HALL_XRAY_OPACITY for every camera but a far, level one, and
 * a door that is down still reads as down: its frame, hood and jamb guards stay solid. A view choice only: nothing in
 * the world reads it.
 */
export function HallXray() {
  const mats = useMemo<THREE.Material[]>(() => [hallPanel(), hallCurtain()], []);
  const st = useRef({ on: false, k: 1, see: false });
  const dir = useMemo(() => new THREE.Vector3(), []);
  const rects = useMemo(() => CANOPIES.map(hallRect), []);
  useFrame(({ camera }, delta) => {
    camera.getWorldDirection(dir);
    const pitch = Math.asin(Math.max(-1, Math.min(1, -dir.y)));
    const px = 150 - camera.position.x, py = 110 - camera.position.z;       // world -> plan
    let dist = Infinity;
    for (const r of rects) {
      const dx = Math.max(r.x0 - px, 0, px - r.x1), dy = Math.max(r.y0 - py, 0, py - r.y1);
      dist = Math.min(dist, Math.hypot(dx, dy, camera.position.y));
    }
    st.current.on = hallSeeThrough(dist, pitch, st.current.on);
    const target = st.current.on ? HALL_XRAY_OPACITY : 1;
    const k = st.current.k + (target - st.current.k) * Math.min(1, Math.min(delta, 0.1) * 12);
    st.current.k = Math.abs(k - target) < 0.004 ? target : k;
    const see = st.current.k < 0.999;
    for (const m of mats) {
      if (see !== st.current.see) { m.transparent = see; m.depthWrite = !see; m.needsUpdate = true; }
      m.opacity = see ? st.current.k : 1;
    }
    st.current.see = see;
  });
  return null;
}
