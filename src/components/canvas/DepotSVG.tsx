import { forwardRef, useRef, useEffect } from 'react';
import { useDepotStore } from '@/store/depotStore';
import { useVehicleStore } from '@/store/vehicleStore';
import { useSimulationStore } from '@/store/simulationStore';
import { poseStore } from '@/engine/motion/poseStore';
import { useQCard } from '@/store/qCardStore';
import { Stall, StallFaultMarks } from './Stall';
import { VehicleDot } from './VehicleDot';
import { ZoneBadges } from './ZoneBadges';
import { LaneOverlay } from './LaneOverlay';
import { ReservationGlow } from './ReservationGlow';
import { WashGantries2D } from './WashGantry2D';
import { TireCells2D } from './TireCell2D';
import { Doors2D, FastChargerRobots2D } from './Robots2D';
import {
  LOT, BESS_YARD, TX_YARD, TX_PAD, CHARGER_TRANSFORMERS, AUX_TRANSFORMER, MV_SWITCHGEAR, BUILDING, WASH, CANOPIES, PARK_RUNS, GATE_W, canopyKind,
  canopyPlants, INGRESS, EGRESS,
  WEST_AISLE_X, EAST_AISLE_X, TEMP_LANE_X, GAP_LANES,
  TEMP_AISLE, EAST_AVENUE, N1_LANE_Y, NORTH_LANE_Y, SOUTH_LANE_Y, BAY_PADS,
} from '@/lib/sitePlan';
import { buildDepotLanes } from '@/engine/motion/LaneGraph';
import { arrivalArchSolids, exitArchSolids, cabinetBackScanners, hallDoors, hallWallSolids, rowEndScanners } from '@/lib/structurePlan';
import { ARRIVAL_ARCH, EXIT_ARCH } from '@/lib/sitePlan';
import { archBoard } from '@/lib/siteArch';

/**
 * The asphalt tint of a divided road, from the lanes the cars drive on it: each
 * stream's drive line plus the 2.8u the tint has always run past it (6u from the
 * centreline at the old 3.2u offset). The perimeter ring's two streams sit at
 * DIFFERENT offsets since its median was added (LaneGraph.DIVIDED_SPAN: the stream
 * beside the canopies stays put and the other moves out), so the band is no longer
 * symmetric about the road's centreline: a typed `centre ± 6` would draw the outer
 * stream's cars 0.8u off the edge of their own road.
 */
const RING = buildDepotLanes();
const TINT_PAST_LANE = 6 - RING.rightOffset;
/** [low, high] plan coordinate of a ring road across its centreline `centre`, from its
 *  two directed lanes: `highLane` is driven on the high-coordinate side (a collector's
 *  EASTBOUND lane, y-DOWN; an avenue's NORTHBOUND lane), `lowLane` on the low side. */
function ringBand(centre: number, highLane: string, lowLane: string): [number, number] {
  return [centre - RING.offsetOf(lowLane) - TINT_PAST_LANE, centre + RING.offsetOf(highLane) + TINT_PAST_LANE];
}
const NORTH_BAND = ringBand(NORTH_LANE_Y, 'NW>Ng0', 'Ng0>NW');
const SOUTH_BAND = ringBand(SOUTH_LANE_Y, 'SW>Sg0', 'Sg0>SW');
const WEST_BAND = ringBand(WEST_AISLE_X, 'SW>NW', 'NW>SW');

/**
 * 2D operations board. Every zone graphic derives from the shared site plan —
 * the same coordinates the engine routes on and the 3D scene renders, so the
 * 2D and 3D views can never drift apart.
 */
/** A canopy board's label on the plan: what it feeds, the gate arches included (siteArch.archBoard). */
function boardTitle(canopy: string): string {
  const arches = [
    archBoard(undefined, ARRIVAL_ARCH).canopy === canopy ? 'the arrival arch' : null,
    archBoard(undefined, EXIT_ARCH).canopy === canopy ? 'the exit arch' : null,
  ].filter((x): x is string => x !== null);
  const feeds = ['the clean arms', 'the vacuum producer', ...arches];
  return `Canopy ${canopy}: its board. It feeds ${feeds.slice(0, -1).join(', ')} and ${feeds[feeds.length - 1]}, and holds the network switch.`;
}

export const DepotSVG = forwardRef<SVGSVGElement>((_, ref) => {
  const stalls = useDepotStore((s) => s.stalls);
  const selectStall = useDepotStore((s) => s.selectStall);
  const vehicles = useVehicleStore((s) => s.vehicles);
  const status = useSimulationStore((s) => s.status);
  const washBayCount = useSimulationStore((s) => s.config.washBayCount);

  const isRunning = status === 'running';

  // Merge the forwarded ref with a local one so we can drive the dots imperatively.
  const svgRef = useRef<SVGSVGElement | null>(null);
  const setRefs = (el: SVGSVGElement | null) => {
    svgRef.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref) (ref as React.MutableRefObject<SVGSVGElement | null>).current = el;
  };

  // IMPERATIVE dot motion: one rAF reads each vehicle's live pose from the
  // poseStore and writes the transform straight onto the DOM — so 132 moving dots
  // never re-render the React tree (that was the frame-by-frame jank). React only
  // re-renders VehicleDot when the roster/status changes.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const svg = svgRef.current;
      if (svg) {
        const nodes = svg.querySelectorAll<SVGGElement>('g[data-vid]');
        for (let i = 0; i < nodes.length; i++) {
          const g = nodes[i];
          const lp = poseStore.get(g.getAttribute('data-vid') || '');
          if (!lp) continue;
          g.style.transform = `translate(${lp.x}px, ${lp.y}px)`;
          const body = g.querySelector('[data-body]');
          if (body) body.setAttribute('transform', `rotate(${(lp.heading * 180) / Math.PI + 90})`);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <svg
      ref={setRefs}
      viewBox="0 0 300 220"
      preserveAspectRatio="xMidYMid meet"
      className="w-full h-full"
      // a click on open map closes whatever is open over it: a stall's popup, a car's Q card
      onClick={() => { selectStall(null); useQCard.getState().close(); }}
    >
      <defs>
        <linearGradient id="borderGlow" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#00B4A6" stopOpacity="0.6" />
          <stop offset="50%" stopColor="#00B4A6" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#00B4A6" stopOpacity="0.6" />
        </linearGradient>
        {/* An out-of-use stall's fill (Stall.tsx: status 'offline'). Stall.tsx has always
            asked for url(#crosshatch), but nothing defined it, so an offline stall drew
            with no fill at all: only its red edge said it was out of use. */}
        <pattern id="crosshatch" patternUnits="userSpaceOnUse" width={1.8} height={1.8} patternTransform="rotate(45)">
          <rect width={1.8} height={1.8} fill="#C00000" opacity={0.22} />
          <line x1={0} y1={0} x2={0} y2={1.8} stroke="#ff4d4d" strokeWidth={0.5} opacity={0.85} />
          <line x1={0} y1={0} x2={1.8} y2={0} stroke="#ff4d4d" strokeWidth={0.5} opacity={0.85} />
        </pattern>
      </defs>

      <rect width="300" height="220" fill="#14141f" />

      {/* grid */}
      {Array.from({ length: 31 }, (_, i) => (
        <line key={`gv${i}`} x1={i * 10} y1={0} x2={i * 10} y2={220} stroke="#ffffff" strokeWidth={0.2} opacity={0.04} />
      ))}
      {Array.from({ length: 23 }, (_, i) => (
        <line key={`gh${i}`} x1={0} y1={i * 10} x2={300} y2={i * 10} stroke="#ffffff" strokeWidth={0.2} opacity={0.04} />
      ))}

      {isRunning && (
        <rect x={2} y={2} width={296} height={216} rx={2} fill="none" stroke="url(#borderGlow)" strokeWidth={1.5}
          className="animate-[border-glow_3s_ease-in-out_infinite]" />
      )}

      {/* ---- lot + fence ---- */}
      <rect x={LOT.x} y={LOT.y} width={LOT.w} height={LOT.h} fill="#1c1c28" stroke="#3a3f4d" strokeWidth={0.8} />

      {/* public road */}
      <rect x={0} y={210} width={300} height={10} fill="#2a2a32" />
      <line x1={0} y1={215} x2={300} y2={215} stroke="#F59E0B" strokeWidth={0.3} strokeDasharray="6,4" />

      {/* ---- circulation (tinted lanes from the plan) ---- */}
      {/* the concrete pads along the bay row's rear doors (the rear apron) and front doors (to the north collector),
          each exactly as long as the row of buildings: sitePlan.BAY_PADS, which the 3D ground draws too */}
      {[BAY_PADS.rear, BAY_PADS.front].map((r, i) => (
        <rect key={`baypad${i}`} x={r.x0} y={r.y0} width={r.x1 - r.x0} height={r.y1 - r.y0} fill="#3a3d42" opacity={0.8} />
      ))}
      {/* north + south collectors */}
      <rect x={LOT.x} y={NORTH_BAND[0]} width={LOT.w} height={NORTH_BAND[1] - NORTH_BAND[0]} fill="#262635" />
      <rect x={LOT.x} y={SOUTH_BAND[0]} width={LOT.w} height={SOUTH_BAND[1] - SOUTH_BAND[0]} fill="#262635" />
      {/* west/east aisles.
          THE EAST AVENUE IS DRAWN FROM ITS REAL PAVEMENT, not a typed width. It was a
          flat `width 12` (18.84 ft) while the actual clear aisle between the TE and E
          stall faces is 24.39 ft — the tint under-drew the road by a third, so the
          picture disagreed with the plan the cars drive. EAST_AVENUE is derived from
          those two columns, so moving either one moves the paint. */}
      <rect x={WEST_BAND[0]} y={56} width={WEST_BAND[1] - WEST_BAND[0]} height={150} fill="#262635" />
      <rect x={EAST_AVENUE.x0} y={26} width={EAST_AVENUE.width} height={180} fill="#262635" />
      {/* canopy pull-out lanes */}
      {[GAP_LANES.westOfA, GAP_LANES.AB, GAP_LANES.BC, GAP_LANES.eastOfC].map((x) => (
        <rect key={`gl${x}`} x={x - 4.5} y={80} width={9} height={84} fill="#262635" opacity={0.8} />
      ))}
      {/* Temp block aisle. Was `TEMP_LANE_X - 5, width 10` = 15.70 ft of tint over what
          is now a 24.39 ft aisle, and it stopped at y=164 even though the aisle runs
          collector to collector. Both now derive: width from the TW/TE stall faces,
          length from the two collectors it actually joins. */}
      <rect x={TEMP_AISLE.x0} y={NORTH_LANE_Y} width={TEMP_AISLE.width}
        height={SOUTH_LANE_Y - NORTH_LANE_Y} fill="#262635" opacity={0.8} />
      {/* N1 approach — the overflow row's own lane. It had no paint because it had no
          lane: N1 traffic was routed up the temp aisle, through N1 stall 5. */}
      {(() => {
        // west end = the graph's N1w stub (the row's first stall, less one bay), east
        // end = the east avenue. Derived, so pulling the N1 row west pulls the paint.
        const n1 = PARK_RUNS.find((r) => r.id === 'N1')!;
        const x0 = n1.x0 - 6;
        return <rect x={x0} y={N1_LANE_Y - 5.3} width={EAST_AVENUE.centre - x0}
          height={10.6} fill="#262635" opacity={0.8} />;
      })()}
      <rect x={TEMP_AISLE.x0} y={N1_LANE_Y} width={TEMP_AISLE.width}
        height={NORTH_LANE_Y - N1_LANE_Y} fill="#262635" opacity={0.8} />

      {/* ---- RIGHT-OF-WAY paint (RAILS P2) ----
           Generated from the SAME directed LaneGraph the cars route on, so the
           markings can never drift from the rules. (The old hand-drawn aisle
           arrows claimed the avenues were one-way; the graph actually makes them
           two-way divided — the picture was contradicting the traffic rules.) */}
      <LaneOverlay />

      {/* ---- structures ---- */}
      {/* Electrical ground: the battery yard (batteries, TX-AUX, primary switchgear) and the transformer yard
          behind the office. Positions are sitePlan's, the same the 3D yard and the clearance solids read. */}
      <rect x={BESS_YARD.x} y={BESS_YARD.y} width={BESS_YARD.w} height={BESS_YARD.h} fill="#23262e" stroke="#9E9E9E" strokeWidth={0.4} strokeDasharray="2,1.5" rx={1} />
      {[0, 1].map((i) => (
        <rect key={`bc${i}`} x={BESS_YARD.x + 18 + i * 10} y={BESS_YARD.y + 13} width={7} height={16} fill="#30343e" stroke="#9E9E9E" strokeWidth={0.3} rx={0.5} />
      ))}
      <rect x={MV_SWITCHGEAR.x - MV_SWITCHGEAR.w / 2} y={MV_SWITCHGEAR.y - MV_SWITCHGEAR.d / 2} width={MV_SWITCHGEAR.w} height={MV_SWITCHGEAR.d}
        fill="#3a3f4b" stroke="#cfd4dc" strokeWidth={0.3} data-testid="plan-switchgear"><title>Primary switchgear, 13.8 kV</title></rect>
      <rect x={TX_YARD.x} y={TX_YARD.y} width={TX_YARD.w} height={TX_YARD.h} fill="#23262e" stroke="#9E9E9E" strokeWidth={0.4} strokeDasharray="2,1.5" rx={1} data-testid="plan-tx-yard" />
      {[...CHARGER_TRANSFORMERS, AUX_TRANSFORMER].map((t) => (
        <g key={t.code} data-testid={`plan-tx-${t.code}`}>
          <title>{`Transformer ${t.code}, 2,500 kVA`}</title>
          <rect x={t.x - TX_PAD.w / 2} y={t.y - TX_PAD.d / 2} width={TX_PAD.w} height={TX_PAD.d} fill="#56705a" stroke="#cfd4dc" strokeWidth={0.25} rx={0.4} />
          <text x={t.x} y={t.y + TX_PAD.d / 2 + 2.6} textAnchor="middle" fontSize={1.9} fill="#ffffff">{t.code.replace('TX-', '')}</text>
        </g>
      ))}
      <text x={BESS_YARD.x + BESS_YARD.w / 2} y={BESS_YARD.y + BESS_YARD.h - 3} textAnchor="middle" fontSize={3.2} fill="#ffffff" fontWeight="bold">BESS · SWGR</text>
      <text x={TX_YARD.x + TX_YARD.w / 2} y={TX_YARD.y + 3.4} textAnchor="middle" fontSize={2.6} fill="#ffffff" fontWeight="bold">TRANSFORMERS</text>

      {/* office + service bays */}
      <rect x={BUILDING.x} y={BUILDING.y} width={BUILDING.w} height={BUILDING.h} fill="#33343c" stroke="#ffffff" strokeWidth={0.4} rx={1} />
      <rect x={BUILDING.x} y={BUILDING.y} width={40} height={BUILDING.h} fill="#3a3b45" opacity={0.7} />
      <text x={BUILDING.x + 20} y={BUILDING.y + 13} textAnchor="middle" fontSize={3} fill="#ffffff">OPERATIONS</text>
      <text x={BUILDING.x + 20} y={BUILDING.y + 18} textAnchor="middle" fontSize={2.2} fill="#87CEEB">CONTROL ROOM</text>
      {[120, 138].map((x, i) => (
        <g key={`svc${i}`}>
          <rect x={x - 8} y={BUILDING.y + 2} width={16} height={BUILDING.h - 4} fill="none" stroke="#ffffff" strokeWidth={0.3} opacity={0.5} strokeDasharray="1.5,1" />
          <text x={x} y={BUILDING.y + BUILDING.h / 2 + 1} textAnchor="middle" fontSize={2.6} fill="#ffffff">{`SVC ${i + 1}`}</text>
        </g>
      ))}

      {/* wash bays */}
      <rect x={WASH.x} y={WASH.y} width={WASH.w} height={WASH.h} fill="#2e3340" stroke="#2196F3" strokeWidth={0.4} rx={1} />
      {[168, 186, 204].map((x, i) => (
        <g key={`wb${i}`}>
          <rect x={x - 8} y={WASH.y + 2} width={16} height={WASH.h - 4} fill="none" stroke="#2196F3" strokeWidth={0.3} opacity={0.55} strokeDasharray="1.5,1" />
          <text x={x} y={WASH.y + WASH.h / 2 + 1} textAnchor="middle" fontSize={2.6} fill="#2196F3">{`W${i + 1}`}</text>
        </g>
      ))}
      {/* pull-through arrows out the bay rears */}
      {[120, 138, 168, 186, 204].map((x) => (
        <polygon key={`pt${x}`} points={`${x},${BUILDING.y - 2.5} ${x - 1.6},${BUILDING.y + 0.5} ${x + 1.6},${BUILDING.y + 0.5}`} fill="#ffffff" opacity={0.35} />
      ))}

      {/* ---- canopies ---- */}
      {CANOPIES.map((c) => (
        <g key={c.id}>
          <rect x={c.x} y={c.y} width={c.w} height={c.h} fill={canopyKind(c) === 'dcfc' ? '#C0000014' : '#00B4A614'}
            stroke={canopyKind(c) === 'dcfc' ? '#C00000' : '#00B4A6'} strokeWidth={0.4} strokeDasharray="3,2" opacity={0.9} rx={1} />
          <line x1={c.cx} y1={c.y + 2} x2={c.cx} y2={c.y + c.h - 2} stroke="#ffffff" strokeWidth={0.3} opacity={0.15} />
        </g>
      ))}
      {/* each charging hall's walls, and a mark at each stall door (structurePlan.hallWallSolids, hallDoors) */}
      <g data-testid="plan-halls">
        {hallWallSolids().map((w, i) => (
          <rect key={`hw${i}`} x={w.r.x0} y={w.r.y0} width={w.r.x1 - w.r.x0} height={w.r.y1 - w.r.y0} fill="#aab2bc" opacity={0.95} />
        ))}
        {hallDoors().map((d) => (
          <line key={`hd-${d.stallId}`} x1={d.x} y1={d.y0} x2={d.x} y2={d.y1} stroke="#e8b10f" strokeWidth={0.25} strokeDasharray="0.8,0.6" opacity={0.8}>
            <title>{`Hall ${d.canopy}: the door of stall ${d.stallId}.`}</title>
          </line>
        ))}
        {cabinetBackScanners().map((q) => (
          <circle key={`cbs-${q.stallId}`} cx={q.x} cy={q.y} r={0.45} fill="#e8b10f" stroke="#1b1f24" strokeWidth={0.1}>
            <title>{`Safety scanner on the back of the stall ${q.stallId} cabinet. It guards the far side of the next car.`}</title>
          </circle>
        ))}
        {rowEndScanners().map((q) => (
          <circle key={`res-${q.stallId}`} cx={q.x} cy={q.y} r={0.55} fill="#e8b10f" stroke="#1b1f24" strokeWidth={0.12}>
            <title>{`Row-end safety scanner. It guards the far side of stall ${q.stallId}.`}</title>
          </circle>
        ))}
      </g>
      {/* the arrival inspection arch: its 2 legs, the beam between them, its pedestal, and the units in the road (sitePlan.ARRIVAL_ARCH) */}
      <g data-testid="plan-arrival-arch">
        <title>Arrival inspection arch. Cameras check the body, the underbody and the tires of each car that arrives.</title>
        <rect x={ARRIVAL_ARCH.cx - ARRIVAL_ARCH.clear / 2} y={ARRIVAL_ARCH.cy - ARRIVAL_ARCH.depth / 2} width={ARRIVAL_ARCH.clear}
          height={ARRIVAL_ARCH.depth} fill="#2a8fa0" opacity={0.35} />
        {arrivalArchSolids().map((k) => (
          <rect key={k.kind} x={k.r.x0} y={k.r.y0} width={k.r.x1 - k.r.x0} height={k.r.y1 - k.r.y0} fill="#aab2bc" stroke="#1b1f24" strokeWidth={0.12} />
        ))}
      </g>
      {/* the exit inspection arch: its 2 legs, the beam between them and its pedestal (sitePlan.EXIT_ARCH) */}
      <g data-testid="plan-exit-arch">
        <title>Exit inspection arch. Cameras identify each car that goes out and check its body, its underbody and its tires.</title>
        <rect x={EXIT_ARCH.cx - EXIT_ARCH.clear / 2} y={EXIT_ARCH.cy - EXIT_ARCH.depth / 2} width={EXIT_ARCH.clear}
          height={EXIT_ARCH.depth} fill="#2a8fa0" opacity={0.35} />
        {exitArchSolids().map((k) => (
          <rect key={k.kind} x={k.r.x0} y={k.r.y0} width={k.r.x1 - k.r.x0} height={k.r.y1 - k.r.y0} fill="#aab2bc" stroke="#1b1f24" strokeWidth={0.12} />
        ))}
      </g>
      {/* each fast-charger canopy's plant, under its south end (sitePlan.CANOPY_PLANT): its board and its vacuum producer */}
      {canopyPlants().map((p) => (
        <g key={`plant-${p.canopy}`} data-testid={`plan-plant-${p.canopy}`}>
          <rect x={p.board.x0} y={p.board.y0} width={p.board.x1 - p.board.x0} height={p.board.y1 - p.board.y0} fill="#8d959e" stroke="#cfd4dc" strokeWidth={0.2}>
            <title>{boardTitle(p.canopy)}</title>
          </rect>
          <rect x={p.vacuum.x0} y={p.vacuum.y0} width={p.vacuum.x1 - p.vacuum.x0} height={p.vacuum.y1 - p.vacuum.y0} fill="#56606e" stroke="#cfd4dc" strokeWidth={0.2}>
            <title>{`Canopy ${p.canopy}: its vacuum producer. It gives the vacuum for the clean arms.`}</title>
          </rect>
        </g>
      ))}
      {/* one label over each run of canopies of a kind: the charger build decides which (chargerBuild.ts) */}
      {(['dcfc', 'l2'] as const).map((k) => {
        const run = CANOPIES.filter((c) => canopyKind(c) === k);
        if (!run.length) return null;
        const x = (run[0].cx + run[run.length - 1].cx) / 2;
        return (
          <text key={k} x={x} y={run[0].y - 2} textAnchor="middle" fontSize={3.6} fill={k === 'dcfc' ? '#C00000' : '#00B4A6'} fontWeight="bold">
            {k === 'dcfc' ? 'DCFC' : 'L2 CHARGING'}
          </text>
        );
      })}

      {/* ---- carports over perimeter parking ---- */}
      {PARK_RUNS.filter((r) => r.carport).map((r) => (
        <rect key={`cp${r.id}`} x={r.carport!.x} y={r.carport!.y} width={r.carport!.w} height={r.carport!.h}
          fill="#1f2a3d" stroke="#3d4f6b" strokeWidth={0.3} opacity={0.65} rx={0.8} />
      ))}
      {/* temp block label */}
      <text x={TEMP_LANE_X} y={77} textAnchor="middle" fontSize={2.8} fill="#F59E0B" fontWeight="bold">TEMP / OVERFLOW</text>

      {/* ---- gates ---- */}
      <rect x={INGRESS.x - GATE_W / 2} y={206} width={GATE_W} height={4} fill="#00B4A6" opacity={0.35} rx={1} />
      <text x={INGRESS.x} y={204.5} textAnchor="middle" fontSize={3.5} fill="#00B4A6" fontWeight="bold">ENTER</text>
      <polygon points={`${INGRESS.x},${206.5} ${INGRESS.x - 2},${209} ${INGRESS.x + 2},${209}`} fill="#00B4A6" />
      <rect x={EGRESS.x - GATE_W / 2} y={206} width={GATE_W} height={4} fill="#C00000" opacity={0.35} rx={1} />
      <text x={EGRESS.x} y={204.5} textAnchor="middle" fontSize={3.5} fill="#C00000" fontWeight="bold">EXIT</text>
      <polygon points={`${EGRESS.x},${209} ${EGRESS.x - 2},${206.5} ${EGRESS.x + 2},${206.5}`} fill="#C00000" />

      {/* ---- live layers (store-driven) ---- */}
      {stalls.map((stall) => (
        <Stall key={stall.id} stall={stall} />
      ))}
      {/* OTTO-Q reservation glow — over the stalls, UNDER the vehicles so a car
          and its number are never obscured. Held-for-inbound stalls pulse red. */}
      <ReservationGlow />
      {vehicles.map((v) => (
        <VehicleDot key={v.id} vehicle={v} />
      ))}
      {/* the cars' open doors, then each fast charger's charge arm (at the car's flank) and cleaning
          arm (over its roof), from the sessions the 3D view draws (Robots2D.tsx) */}
      <Doors2D />
      <FastChargerRobots2D />
      {/* a faulted charger's FAULT mark, over its folded arms */}
      <StallFaultMarks />
      {/* the wash bays' rollover machines, over the cars they pass over (docs/OTTO-WASH.md) */}
      <WashGantries2D count={washBayCount} />
      {/* the service bays' wheel machines: 2 arms on tracks, the wheel walls, the tool stations (docs/OTTO-TIRE-V2-DESIGN.md) */}
      <TireCells2D />
      <ZoneBadges />

      {/* watermark */}
      <g opacity={0.04} transform="translate(130, 105)">
        <svg viewBox="0 0 100 100" width="40" height="40">
          <path d="M50 5 L93 27.5 L93 72.5 L50 95 L7 72.5 L7 27.5 Z" fill="#C00000" />
          <path d="M50 20 L78 35 L78 65 L50 80 L22 65 L22 35 Z" fill="none" stroke="white" strokeWidth="3" />
        </svg>
      </g>
    </svg>
  );
});

DepotSVG.displayName = 'DepotSVG';
