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
import { cellPlace, stockCols, STOCK_COLS, type WheelPlace } from '@/lib/ottoTire/tireWheels';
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
 * the ones the machine has (liftStore, Vehicle3D). The upper tier's stock is a STAND-IN: OTTO-Q does not carry what each
 * cell holds yet, so the stock columns are drawn full of one model's wheels.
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
const STOCK_MAX = STOCK_COLS.length * SIDES.length;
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

/**
 * One bay's loose wheels, in the bay's frame (metres): the job's wheels that are not on a hub, and the stand-in stock.
 * It draws what tireWheelsOf(session) says, and nothing when the session did not change.
 */
function BayWheels({ bayId }: { bayId: string }) {
  const stockModel = useMemo(() => wheelModel(CYCLE_MODEL)!, []);
  const stockV = useMemo(() => tireVehicleForModel(CYCLE_MODEL), []);
  const stock = useMemo(() => stockModel.wheel.map((p) => {
    const m = new THREE.InstancedMesh(p.geometry, materialFor(p.kind, stockModel.finish), STOCK_MAX);
    m.count = 0;
    m.frustumCulled = false;
    m.raycast = () => {};
    return m;
  }), [stockModel]);
  useEffect(() => () => { for (const m of stock) m.dispose(); }, [stock]);
  // the job's own wheels: a pool of nodes, each a mesh a finish, re-skinned when the car's model changes
  const loose = useMemo(() => Array.from({ length: LOOSE_MAX }, () => {
    const g = new THREE.Group();
    g.visible = false;
    g.matrixAutoUpdate = false;
    return g;
  }), []);
  const skinned = useRef<string | null>(null);
  const drawn = useRef<{ session: TireSession | null; stockJob: string }>({ session: null, stockJob: '' });

  useFrame(() => {
    const s = twinMotionDriver.tireSessionAt(bayId) ?? IDLE_TIRE;
    if (s === drawn.current.session) return;
    drawn.current.session = s;
    // a car the yard draws as the one generic car keeps its wheels: nothing of the job is drawn loose
    const model = s.model ? wheelModel(s.model) : null;
    const job = model ? tireWheelsOf(s) : null;
    // the stand-in stock: every stock column, less the 2 a replacement takes from
    const stockJob = job ? job.job : 'none';
    if (stockJob !== drawn.current.stockJob) {
      drawn.current.stockJob = stockJob;
      let n = 0;
      for (const side of SIDES) {
        for (const col of stockCols(job ? job.job : null)) {
          placeMatrix(cellPlace(side, 1, col, stockV.tyreR, stockV.tyreW, 'stock'), wheelM);
          for (const m of stock) m.setMatrixAt(n, wheelM);
          n++;
        }
      }
      for (const m of stock) { m.count = n; m.instanceMatrix.needsUpdate = true; }
    }
    const places = job ? job.places.filter((p) => p.on !== 'hub') : [];
    if (model && places.length && skinned.current !== model.key) {
      skinned.current = model.key;
      for (const g of loose) {
        g.clear();
        for (const p of model.wheel) g.add(new THREE.Mesh(p.geometry, materialFor(p.kind, model.finish)));
      }
    }
    loose.forEach((g, i) => {
      const p = places[i];
      g.visible = !!p;
      if (p) { placeMatrix(p, g.matrix); g.matrixWorldNeedsUpdate = true; }
    });
  });

  return (
    <group name="tireWheels">
      {stock.map((m, i) => <primitive key={`stock-${i}`} object={m} />)}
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
