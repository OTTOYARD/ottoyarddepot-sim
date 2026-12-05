import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { OPS_SHELL } from '@/lib/structurePlan';
import { BAY_STALL_Y } from '@/lib/sitePlan';
import { PLAN_UNITS_PER_METRE } from '@/lib/ottoChargeArm/cobotSpec';
import { cellAngles, cellHome } from '@/lib/ottoTire/tireCellProgram';
import { IDLE_TIRE, tireSessionAngles, tireVehicleForModel, tireWheelsOf, type TireSession } from '@/lib/ottoTire/tireSession';
import { CYCLE_MODEL } from '@/lib/ottoTire/tireProgram';
import { SIDES } from '@/lib/ottoTire/tireCellProgram';
import { cellPlace, type WheelPlace } from '@/lib/ottoTire/tireWheels';
import { SET_COLS, standInWheels, stockWheels, wallJobFor, type WheelWallStock } from '@/lib/ottoTire/wheelWall';
import { vehicleModelKey } from '@/lib/fleetModels/vehicleModel';
import { FLEET_SPECS } from '@/lib/fleetModels';
import { yardModel, type YardModel } from '@/lib/fleetModels/yardLod';
import { materialFor } from './fleetYard';
import { twinMotionDriver } from '@/engine/TwinMotionDriver';
import { poseSkeleton, type DepotCad } from '@/lib/robotics/cadDepot';
import type { DetailDirector } from '@/lib/robotics/cadDetail';
import { makeFlexFleet, type FlexFleet } from '@/lib/robotics/flexMesh';
import { DECK_Y } from './coordUtils';
import { makeInstancedFleet, clearFleetSlot, type InstancedFleet } from './instancedFleet';
import { drawRobot, type DetailFleets } from './detailDraw';
import { FAR_FLEX_OPTIONS } from './cadFleet';

/**
 * OTTO-TIRE v2: the robotic wheel service in each service bay (docs/OTTO-TIRE-V2-DESIGN.md), as the engineering CAD
 * (cad/ tire_cell.py, robotics/cadDepot.ts): an arm each side of the car on its track in the floor, the wheel head on
 * each wrist, the lift's saddles and arms flush in the floor, a wheel wall and a tool station each side, the cabinets on
 * the north wall, and their lines.
 *
 * This component DRAWS; it decides nothing. OTTO-Q seats a car in a service bay for its tire work (otto-q-core 0842: a
 * worn set replaced, or the quarterly rotation), and the motion driver plays the bay's machine inside the seat
 * (engine/motion/tireGate.ts, the one evaluation): this draws exactly that session's pose each frame, and the lift's
 * rise under the car is drawn on the car (liftStore, Vehicle3D). At home, as for a seat for other work, both arms are
 * parked at the exit end beside the tool stations, the lift down, and a car drives in between the tracks' covers.
 * Every bay's machine is one instance of one set of meshes (instancedFleet.ts), and near the camera the detail model
 * (cadDetail.ts). robotics/cadYard.test.ts holds it inside the bay and clear of a car driving through;
 * structurePlan.tireBaySolids carries its footprint into the site plan's solids.
 *
 * WHEELS (tireWheels.ts): a wheel the head holds and a wheel of the job standing in a cell are drawn here, as the car's
 * own model's wheel (the yard car's baked wheel, fleetModels/yardLod.ts); the car draws the wheels on its hubs, and not
 * the ones the machine has (liftStore, Vehicle3D). The walls' stock is what OTTO-Q says each bay's walls hold (otto-q-core
 * 0864, lib/ottoTire/wheelWall.ts): each set as its own car's wheels, in its own cell. While the twin says nothing of the
 * walls (an older engine, no run) the upper tier is drawn full of one model's wheels, a stand-in.
 *
 * FRAME: each bay's group stands on the bay's drive line at its lift mark (plan y BAY_STALL_Y), on the deck. The CAD's
 * bay frame (metres, +X west, +Z north) is the yard's own axes there (world x = 150 - plan x, world z = 110 - plan y),
 * scaled to plan units. Until the CAD has loaded the bays stand empty: the machine has no simple stand-in.
 */

const HOME = cellAngles(cellHome());
/** The status beacon: ready for a car at home, working, and on its way home (OTTO-WASH's colours). */
const READY = 0x00e5ff;
const WORKING = 0x35d07f;
const FINISHING = 0xffb020;
const beaconFor = (s: TireSession): number => (s.phase === 'working' ? WORKING : s.phase === 'finishing' ? FINISHING : READY);

/** The most wheels of a job that are off the hubs at once, both sides: 3 a side (tireWheels.test.ts). */
const LOOSE_MAX = 6;
/** The most stock wheels a bay's walls show: every set cell of both tiers, 2 wheels each, both sides. */
const STOCK_MAX = SET_COLS.length * 2 * 2 * SIDES.length;
const wheelModel = (key: string | null): YardModel | null => {
  const spec = FLEET_SPECS.find((f) => f.key === key);
  return spec ? yardModel(spec) : null;
};
const wheelM = new THREE.Matrix4();
const wheelQ = new THREE.Quaternion();
const wheelP = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
/** A wheel's node in the bay's frame: the baked wheel's outer face is its +Z. */
function placeMatrix(p: WheelPlace, out: THREE.Matrix4): THREE.Matrix4 {
  return out.compose(wheelP.set(p.x, p.y, p.z), wheelQ.setFromAxisAngle(UP, Math.atan2(p.nx, p.nz)), ONE);
}

/** A wheel's node: hidden, and placed by its matrix. */
function node(): THREE.Group {
  const g = new THREE.Group();
  g.visible = false;
  g.matrixAutoUpdate = false;
  return g;
}
/** Give a node one model's wheel: a mesh a finish. The geometries and materials are the yard's own, shared. */
function skin(g: THREE.Group, m: YardModel): void {
  g.clear();
  for (const p of m.wheel) g.add(new THREE.Mesh(p.geometry, materialFor(p.kind, m.finish)));
}

/**
 * One bay's loose wheels, in the bay's frame (metres): the job's wheels that are not on a hub, and the walls' stock.
 * The stock is what OTTO-Q says the bay's walls hold (twinMotionDriver.wheelWallAt, otto-q-core 0864), each set drawn
 * as its own car's wheels in its own cell; while the twin says nothing of the walls it is the stand-in. It draws again
 * only when the session or the walls changed.
 */
function BayWheels({ bayId }: { bayId: string }) {
  // the stock: a pool of nodes, each re-skinned when the model of the wheel it draws changes
  const stock = useMemo(() => Array.from({ length: STOCK_MAX }, node), []);
  const stockSkin = useRef<(string | null)[]>(Array.from({ length: STOCK_MAX }, () => null));
  // the job's own wheels: a pool of nodes, each a mesh a finish, re-skinned when the car's model changes
  const loose = useMemo(() => Array.from({ length: LOOSE_MAX }, node), []);
  const skinned = useRef<string | null>(null);
  const drawn = useRef<{ session: TireSession | null; wall: WheelWallStock | null | undefined }>({ session: null, wall: undefined });

  useFrame(() => {
    const s = twinMotionDriver.tireSessionAt(bayId) ?? IDLE_TIRE;
    const wall = twinMotionDriver.wheelWallAt(bayId);
    if (s === drawn.current.session && wall === drawn.current.wall) return;
    drawn.current = { session: s, wall };
    // a car the yard draws as the one generic car keeps its wheels: nothing of the job is drawn loose
    const model = s.model ? wheelModel(s.model) : null;
    const job = model ? tireWheelsOf(s) : null;
    // the stock: the sets OTTO-Q names, less the job's own; the stand-in while the twin says nothing of the walls
    const wallJob = wallJobFor(s, vehicleModelKey);
    const wheels = wall === undefined ? standInWheels(wallJob) : wall ? stockWheels(wall, wallJob, s.plan ?? null) : [];
    let n = 0;
    for (const side of SIDES) {
      for (const w of wheels) {
        if (n >= STOCK_MAX) break;
        // a set's wheels are its car's model's; a car the yard has no model for, and the stand-in, the cycle model's
        const key = (w.vehicleId ? vehicleModelKey(w.vehicleId) : null) ?? CYCLE_MODEL;
        const m = wheelModel(key) ?? wheelModel(CYCLE_MODEL)!;
        const g = stock[n];
        if (stockSkin.current[n] !== m.key) { stockSkin.current[n] = m.key; skin(g, m); }
        const v = tireVehicleForModel(m.key);
        placeMatrix(cellPlace(side, w.tier, w.col, v.tyreR, v.tyreW, 'stock'), g.matrix);
        g.matrixWorldNeedsUpdate = true;
        g.visible = true;
        n++;
      }
    }
    for (let i = n; i < STOCK_MAX; i++) stock[i].visible = false;
    const places = job ? job.places.filter((p) => p.on !== 'hub') : [];
    if (model && places.length && skinned.current !== model.key) {
      skinned.current = model.key;
      for (const g of loose) skin(g, model);
    }
    loose.forEach((g, i) => {
      const p = places[i];
      g.visible = !!p;
      if (p) { placeMatrix(p, g.matrix); g.matrixWorldNeedsUpdate = true; }
    });
  });

  return (
    <group name="tireWheels">
      {stock.map((g, i) => <primitive key={`stock-${i}`} object={g} />)}
      {loose.map((g, i) => <primitive key={`loose-${i}`} object={g} />)}
    </group>
  );
}

/** One bay's machine: its skeleton at home, drawn into its slot of the shared meshes. */
function CadTireBay({ bayId, planX, cad, fleet, flex, slot, detail, director }: {
  bayId: string;
  planX: number;
  cad: DepotCad;
  fleet: InstancedFleet;
  flex: FlexFleet | null;
  slot: number;
  detail: DetailFleets | null;
  director: DetailDirector | null;
}) {
  const machineRef = useRef<THREE.Group>(null);
  const skel = useMemo(() => {
    const s = cad.skeleton();
    poseSkeleton(s, HOME);
    return s;
  }, [cad]);
  useEffect(() => () => clearFleetSlot(fleet, slot), [fleet, slot]);
  useEffect(() => () => flex?.clear(slot), [flex, slot]);
  // where it stands, for the detail choice: the bay's middle, 2 m up, 6 m round (rails, portal, racks and cabinets)
  useEffect(() => {
    if (!director) return;
    director.place('tire_cell', slot, 150 - planX, DECK_Y + 2 * PLAN_UNITS_PER_METRE, 110 - BAY_STALL_Y, 6 * PLAN_UNITS_PER_METRE);
    return () => director.remove('tire_cell', slot);
  }, [director, planX, slot]);
  const seen = useRef({ detail: false });
  const posed = useRef<TireSession>(IDLE_TIRE);

  useFrame(() => {
    // the session the motion driver stepped this frame; re-pose only when it moved
    const s = twinMotionDriver.tireSessionAt(bayId) ?? IDLE_TIRE;
    if (s !== posed.current) {
      poseSkeleton(skel, s.phase === 'home' ? HOME : tireSessionAngles(s));
      posed.current = s;
    }
    machineRef.current?.updateWorldMatrix(true, true);
    drawRobot({ fleet, flex, slot }, detail, skel.segments, skel, beaconFor(s), 2.2, [], seen.current);
  });

  return (
    <group position={[150 - planX, DECK_Y, 110 - BAY_STALL_Y]}>
      {/* the CAD is in metres, in this same bay frame: scale it to plan units */}
      <group ref={machineRef} scale={PLAN_UNITS_PER_METRE}>
        <primitive object={skel.root} />
        <BayWheels bayId={bayId} />
      </group>
    </group>
  );
}

/** Every service bay's machine as one instance of the CAD's meshes. */
function CadTireBays({ cad, bays, detail, director }: {
  cad: DepotCad;
  bays: readonly { id: string; x: number }[];
  detail: DetailFleets | null;
  director: DetailDirector | null;
}) {
  const fleet = useMemo(() => makeInstancedFleet(cad.parts, bays.length, { receiveShadow: true }), [cad, bays.length]);
  useEffect(() => () => fleet.dispose(), [fleet]);
  // the depot model's lines: round tubes seated in their fittings, the chains as boxes
  const flex = useMemo(() => (cad.flex.length ? makeFlexFleet(cad.flex, bays.length, FAR_FLEX_OPTIONS.tire_cell) : null), [cad, bays.length]);
  useEffect(() => () => flex?.dispose(), [flex]);
  useEffect(() => { for (const m of fleet.meshes) m.count = bays.length; }, [fleet, bays.length]);
  return (
    <group name="tireBays">
      {fleet.meshes.map((m, i) => <primitive key={`tirepart-${i}`} object={m} />)}
      {flex && <primitive object={flex.group} />}
      {bays.map((b, i) => <CadTireBay key={b.id} bayId={b.id} planX={b.x} cad={cad} fleet={fleet} flex={flex} slot={i} detail={detail} director={director} />)}
    </group>
  );
}

/** The service bays' machines: one OTTO-TIRE in each, once its CAD has loaded (cadFleet.ts). */
export function TireBays({ cad, detail = null, director = null }: {
  cad: DepotCad | null; detail?: DetailFleets | null; director?: DetailDirector | null;
}) {
  const bays = useMemo(() => OPS_SHELL.bays.filter((b) => b.kind === 'service'), []);
  if (!cad) return null;
  return <CadTireBays cad={cad} bays={bays} detail={detail} director={director} />;
}
