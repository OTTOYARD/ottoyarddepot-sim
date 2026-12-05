/**
 * THE ROBOTS' NUMBERS, FOR THE CAD — one home, read from the twin's own specs.
 *
 * The OTTOYARD robots are drawn in the depot from parametric code: the OTTO-CHARGE ARM
 * (`ottoChargeArm/cobotSpec.ts`, `cabinetEnvelope.ts`), the OTTO-CLEAN ARM
 * (`ottoCleanArm/cleanArmSpec.ts`, `cleanArmPlacement.ts`) and the OTTO-WASH gantry
 * (`ottoWash/washSpec.ts`), against the car of `vehicleEnvelope.ts`. The engineering CAD
 * in `cad/` (CadQuery, STEP + GLB + bill of materials) must be the SAME machines, so it
 * reads its interface dimensions from `cad/spec/robots.json`, and that file is this
 * function's output, committed.
 *
 * `cadSpec.test.ts` holds the committed file equal to this function. Change a link length,
 * a mount height, a brush radius or the car, and the test fails until the snapshot is
 * rewritten and the CAD rebuilt:
 *
 *     CAD_SPEC_WRITE=1 npx vitest run src/lib/robotics/cadSpec.test.ts
 *     cad/.venv/bin/python cad/build.py
 *
 * UNITS. Everything here is METRES (the wash gantry's plan units are converted once, below,
 * with the twin's own yardstick). The CAD works in millimetres and converts on read.
 *
 * FRAMES (the CAD keeps the twin's frames, so a CAD point is a twin point):
 *   charge arm  the arm base frame: origin on J1's axis at the top of the mount collar,
 *               +Y up, +Z toward the car, X along the car.
 *   clean arm   the parked car's frame: origin at the car's centre on grade, +Y up,
 *               +X toward the nose, +Z toward the car's right flank.
 *   wash        the bay's frame: origin at the parked car's centre on grade, +Y up,
 *               X across the bay, +Z = -dy (south, toward the entry door).
 */
import {
  ARM_SCALE, FLANK_STANDOFF_M, JOINT_NAMES, METRES_PER_PLAN_UNIT, MOUNT_HEIGHT_M, OTTO_CHARGE_ARM,
  PEDESTAL_TO_CAR_CENTRE_M, SERVICE_WINDOW,
} from '@/lib/ottoChargeArm/cobotSpec';
import { STOWED } from '@/lib/ottoChargeArm/cobotIK';
import {
  ARM_MOUNT_PU, CABINET_BACKSET_PU, DCFC_CABINET_PU, MOUNT_PLATE_UNDERSIDE_M,
} from '@/lib/ottoChargeArm/cabinetEnvelope';
import {
  BODY_ROOF_M, CABIN, CAR_LENGTH_M, CAR_WIDTH_M, DOOR, ROOF_POD, WHEEL_RADIUS_M,
} from '@/lib/ottoChargeArm/vehicleEnvelope';
import { ARM_REACH, BASE_JOINT_NAMES, HEAD_JOINT_NAMES } from '@/lib/ottoChargeArm/mateSolver';
import { MODEL_TOWARD } from '@/lib/robotics/liveFollow';
import { postFeeders } from '@/lib/siteFeeders';
import { PEAK_FREE_AIR_M3_MIN, airMains } from '@/lib/siteAir';
import { armRuns, canopyBoards, vacuumMains } from '@/lib/siteCanopy';
import { archFeed, exitArchFeed } from '@/lib/siteArch';
import { canopyGuardPlant } from '@/lib/siteGuard';
import { serviceBayFeeds } from '@/lib/siteService';
import {
  CLEAN_ARM, CLEAN_PHASE_S, MAST_FOOT_MAX, MAST_FOOT_MIN, PIVOT_Y_MAX, PIVOT_Y_MIN, WAND_RETRACTED,
} from '@/lib/ottoCleanArm/cleanArmSpec';
import { cleanJointsAt, sidesFor } from '@/lib/ottoCleanArm/cleanArmPose';
import {
  CANOPY_EAVE_U, CANOPY_HALF_U, CANOPY_RIDGE_U, HEADER_DEPTH_U, HEADER_PURLINS_U, HEADER_WIDTH_U,
  PURLIN_UNDERSIDE_U, canopyRoofAt,
} from '@/lib/ottoCleanArm/cleanArmPlacement';
import { DECK_Y } from '@/components/canvas/three/coordUtils';
import {
  DETAIL_ARM, PASS_NOMINAL_S, WASH_GANTRY, WASH_HOME_DY, WASH_PHASE_S, WASH_TRAVEL,
} from '@/lib/ottoWash/washSpec';
import {
  CABINETS as TB_CABINETS, COVER_NEST as TB_COVER_NEST, COVER_RIM as TB_COVER_RIM, SOCKET_RACK as TB_SOCKET_RACK, HEAD as TB_HEAD, LIFT as TB_LIFT, PORTAL as TB_PORTAL,
  RACK as TB_RACK, SLEW as TB_SLEW, TROLLEY as TB_TROLLEY, ZAXIS as TB_ZAXIS,
} from '@/lib/ottoTire/tireSpec';
import { TIRE_BAY } from '@/lib/ottoTire/tireBayFit';
import { homeState as tbHome, tireAngles as tbAngles } from '@/lib/ottoTire/tireProgram';
import {
  ARM as TC_ARM, CABINETS as TC_CABINETS, FINGER as TC_FINGER, HANG as TC_HANG, TOOLS as TC_TOOLS, TRACK as TC_TRACK,
  TURN_STAND as TC_TURN_STAND, WALL as TC_WALL,
} from '@/lib/ottoTire/tireCellSpec';
import { cellAngles as tcAngles, cellHome as tcHome } from '@/lib/ottoTire/tireCellProgram';

const M = METRES_PER_PLAN_UNIT;
/** Round to 0.1 mm, so the snapshot is stable across float noise and readable. */
const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;
const mm = (u: number): number => r4(u * M);

/** A car's centre stands this far out from its canopy's spine (sitePlan's charger columns). */
export const NOMINAL_STALL_OFFSET_U = 7;

export function cadSpec() {
  const s = OTTO_CHARGE_ARM;
  const headerBottomU = canopyRoofAt(NOMINAL_STALL_OFFSET_U) - PURLIN_UNDERSIDE_U - HEADER_DEPTH_U;
  const columnBottomM = CLEAN_ARM.link1Y + CLEAN_ARM.j1.h / 2 + 0.05;
  const G = WASH_GANTRY;
  return {
    version: 1,
    units: 'metres',
    yardstick_m_per_plan_unit: M,
    chargeArm: {
      armScale: ARM_SCALE,
      shoulderHeight: r4(s.shoulderHeight),
      shoulderOffset: r4(s.shoulderOffset),
      upperArm: r4(s.upperArm),
      forearm: r4(s.forearm),
      wrist: r4(s.wrist),
      tool: r4(s.tool),
      radii: Object.fromEntries(Object.entries(s.radii).map(([k, v]) => [k, r4(v)])),
      limits: Object.fromEntries(Object.entries(s.limits).map(([k, v]) => [k, v.map(r4)])),
      jointNames: [...JOINT_NAMES],
      stowed: Object.fromEntries(Object.entries(STOWED).map(([k, v]) => [k, r4(v)])),
      mountHeight: MOUNT_HEIGHT_M,
      mountPlateUnderside: MOUNT_PLATE_UNDERSIDE_M,
      pedestalToCarCentre: r4(PEDESTAL_TO_CAR_CENTRE_M),
      flankStandoff: r4(FLANK_STANDOFF_M),
      serviceWindow: {
        alongMin: SERVICE_WINDOW.alongMin, alongMax: SERVICE_WINDOW.alongMax,
        heightMin: SERVICE_WINDOW.heightMin, heightMax: SERVICE_WINDOW.heightMax,
      },
      cabinet: {
        width: mm(DCFC_CABINET_PU.width), height: mm(DCFC_CABINET_PU.height), depth: mm(DCFC_CABINET_PU.depth),
        padHeight: mm(DCFC_CABINET_PU.padHeight), backset: mm(CABINET_BACKSET_PU),
      },
      armMount: {
        riser: mm(ARM_MOUNT_PU.riser), bridge: mm(ARM_MOUNT_PU.bridge), padFront: mm(ARM_MOUNT_PU.padFront),
        top: mm(ARM_MOUNT_PU.top),
      },
      // Each post's 480 V feed and network run in the site's duct bank (siteFeeders.ts), for the cable schedule's notes:
      // the charger is a whole charger since 2026-11-15, fed straight from its transformer.
      siteFeeders: {
        posts: postFeeders().map((f) => ({
          post: f.post, transformer: f.transformer, acM: Math.round(f.acM * 10) / 10, netM: Math.round(f.netM * 10) / 10,
          dropPct: Math.round(f.dropPct * 100) / 100,
        })),
      },
      // The moving base (mateSolver.ARM_REACH): the rail along the car, the cross-slide toward it, the two-connector head.
      baseStage: {
        railTail: ARM_REACH.railTailM, railNose: ARM_REACH.railNoseM,
        crossIn: ARM_REACH.crossInM, crossOut: ARM_REACH.crossOutM,
        modelToward: MODEL_TOWARD,
        jointNames: [...BASE_JOINT_NAMES],
      },
      head: {
        connectors: [...ARM_REACH.heads], offsetX: { ...ARM_REACH.headOffsetX }, offsetZ: ARM_REACH.headOffsetZ,
        stroke: ARM_REACH.headStrokeM, jointNames: { ...HEAD_JOINT_NAMES },
      },
    },
    cleanArm: {
      mountX: CLEAN_ARM.mountX,
      link1Y: CLEAN_ARM.link1Y,
      link2Drop: CLEAN_ARM.link2Drop,
      link1: { ...CLEAN_ARM.link1 },
      link2: { ...CLEAN_ARM.link2 },
      j1: { ...CLEAN_ARM.j1 },
      j2: { ...CLEAN_ARM.j2 },
      column: { ...CLEAN_ARM.column },
      mast: { ...CLEAN_ARM.mast, sections: [...CLEAN_ARM.mast.sections] },
      pivotBelowFoot: CLEAN_ARM.pivotBelowFoot,
      wrist: { ...CLEAN_ARM.wrist },
      wand: { ...CLEAN_ARM.wand },
      nozzle: { ...CLEAN_ARM.nozzle },
      visionPod: { ...CLEAN_ARM.visionPod, line: { ...CLEAN_ARM.visionPod.line } },
      pivotZ: r4(CLEAN_ARM.pivotZ),
      limits: {
        j2: CLEAN_ARM.limits.j2.map(r4), pitch: CLEAN_ARM.limits.pitch.map(r4), nozzle: CLEAN_ARM.limits.nozzle.map(r4),
      },
      mastFootMax: r4(MAST_FOOT_MAX),
      mastFootMin: r4(MAST_FOOT_MIN),
      pivotYMax: r4(PIVOT_Y_MAX),
      pivotYMin: r4(PIVOT_Y_MIN),
      wandRetracted: r4(WAND_RETRACTED),
      phaseSeconds: { ...CLEAN_PHASE_S },
      /** the twin's home (stowed) pose, from its own choreography: cleanJointsAt('home', 0, sidesFor(+1)) */
      home: Object.fromEntries(Object.entries(cleanJointsAt('home', 0, sidesFor(1))).map(([k, v]) => [k, r4(v)])),
      canopy: {
        ridge: mm(CANOPY_RIDGE_U), eave: mm(CANOPY_EAVE_U), half: mm(CANOPY_HALF_U),
        purlins: HEADER_PURLINS_U.map(mm), purlinUnderside: mm(PURLIN_UNDERSIDE_U),
        headerDepth: mm(HEADER_DEPTH_U), headerWidth: mm(HEADER_WIDTH_U),
        nominalStallOffset: mm(NOMINAL_STALL_OFFSET_U),
        /** the header's underside at J1 over a nominal stall, metres above the deck */
        headerBottomAboveDeck: mm(headerBottomU - DECK_Y),
        /** the drop column's foot, metres above the deck (cleanArmPlacement.columnBottom) */
        columnBottomAboveDeck: r4(columnBottomM),
      },
    },
    wash: {
      travel: { north: mm(WASH_TRAVEL.north), south: mm(WASH_TRAVEL.home) },
      homeDy: mm(WASH_HOME_DY),
      gantry: {
        legX: mm(G.legX),
        leg: { w: mm(G.leg.w), d: mm(G.leg.d), dy: mm(G.leg.dy), top: mm(G.leg.top) },
        trolley: { w: mm(G.trolley.w), d: mm(G.trolley.d), h: mm(G.trolley.h) },
        beam: { y0: mm(G.beam.y0), y1: mm(G.beam.y1), dy0: mm(G.beam.dy0), dy1: mm(G.beam.dy1) },
        rail: { w: mm(G.rail.w), h: mm(G.rail.h), from: mm(G.rail.from), to: mm(G.rail.to) },
        arch: { dy: mm(G.arch.dy), x: mm(G.arch.x), top: mm(G.arch.top), r: mm(G.arch.r), nozzles: G.arch.nozzles },
        dryer: {
          dy: mm(G.dryer.dy),
          top: {
            halfLen: mm(G.dryer.top.halfLen), d: mm(G.dryer.top.d), h: mm(G.dryer.top.h),
            gap: mm(G.dryer.top.gap), retractY: mm(G.dryer.top.retractY),
          },
          side: {
            w: mm(G.dryer.side.w), d: mm(G.dryer.side.d), y0: mm(G.dryer.side.y0), y1: mm(G.dryer.side.y1),
            gap: mm(G.dryer.side.gap), retractX: mm(G.dryer.side.retractX),
          },
        },
        light: { y: mm(G.light.y), x: mm(G.light.x) },
      },
      /** the two detail arms: each track and dock, the polishing head, and the parked pose (metres, radians) */
      detail: {
        trackX: mm(G.detail.trackX), dockDy: mm(G.detail.dockDy), trackTo: mm(G.detail.trackTo),
        tool: DETAIL_ARM.toolM, padR: mm(G.detail.padR), stow: { ...DETAIL_ARM.stow },
      },
      passSeconds: { ...PASS_NOMINAL_S },
      phaseSeconds: { ...WASH_PHASE_S },
    },
    // OTTO-TIRE, the service bays' wheel robots and lift (ottoTire/tireSpec.ts), in the bay's frame, metres. `stowed` is the
    // machine at rest (homeState): every joint's value there, as tireAngles names them.
    tire: {
      bay: { ...TIRE_BAY },
      portal: { ...TB_PORTAL },
      trolley: { ...TB_TROLLEY },
      slew: { ...TB_SLEW, from: r4(TB_SLEW.from), to: r4(TB_SLEW.to) },
      zaxis: { ...TB_ZAXIS, guideY: [...TB_ZAXIS.guideY] },
      head: { ...TB_HEAD },
      rack: { ...TB_RACK, newZ: [...TB_RACK.newZ], oldZ: [...TB_RACK.oldZ] },
      coverNest: { ...TB_COVER_NEST, coverRim: TB_COVER_RIM },
      socketRack: { ...TB_SOCKET_RACK, ringY: [...TB_SOCKET_RACK.ringY] },
      lift: { ...TB_LIFT, postZ: [...TB_LIFT.postZ], reach: [...TB_LIFT.reach] },
      cabinets: { bay: { ...TB_CABINETS.bay }, hpu: { ...TB_CABINETS.hpu }, portal: { ...TB_CABINETS.portal } },
      stowed: Object.fromEntries(Object.entries(tbAngles(tbHome())).map(([k, v]) => [k, r4(v)])),
    },
    // OTTO-TIRE v2, the 2 arms and the wheel wall (ottoTire/tireCellSpec.ts), in the bay's frame, metres and radians. It
    // shares `tire`'s bay, lift and head. `stowed` is the cell at rest (cellHome), as cellAngles names the joints.
    tireCell: {
      arm: { ...TC_ARM, limits: TC_ARM.limits.map((l) => [...l]) },
      track: { ...TC_TRACK },
      hang: { ...TC_HANG },
      finger: { ...TC_FINGER },
      wall: { ...TC_WALL, tierBottom: [...TC_WALL.tierBottom] },
      tools: { ...TC_TOOLS, ringY: [...TC_TOOLS.ringY] },
      turnStand: { ...TC_TURN_STAND },
      cabinets: { bay: { ...TC_CABINETS.bay }, hpu: { ...TC_CABINETS.hpu }, armW: { ...TC_CABINETS.armW }, armE: { ...TC_CABINETS.armE } },
      stowed: Object.fromEntries(Object.entries(tcAngles(tcHome())).map(([k, v]) => [k, r4(v)])),
    },
    car: {
      length: r4(CAR_LENGTH_M),
      width: r4(CAR_WIDTH_M),
      roof: BODY_ROOF_M,
      roofPod: { ...ROOF_POD },
      wheelRadius: WHEEL_RADIUS_M,
      door: { ...DOOR },
      cabin: { ...CABIN },
    },
    // The depot's one compressed-air plant and its mains (siteAir.ts, 2026-11-16), for the clean arm's and the wash
    // machine's notes: the charge arm takes no air since its head is electric.
    site: {
      airPlant: 'the ops building\'s office block, its south-east corner beside service bay 1',
      airMains: airMains().map((m) => ({ to: m.to, lengthM: Math.round(m.lengthM * 10) / 10 })),
      peakFreeAirM3Min: PEAK_FREE_AIR_M3_MIN,
      // Each fast-charger canopy's plant and what its OTTO-CLEAN ARMs take from it (siteCanopy.ts, 2026-11-16), for the
      // clean arm's supply, network and vacuum notes. The 30-post build: 3 canopies of 10 arms.
      canopyPlant: 'under each fast-charger canopy\'s south end: its board west of the last spine column, its vacuum producer east of it',
      cleanArmRuns: armRuns().map((r) => ({
        stall: r.stall, canopy: r.canopy, supplyM: Math.round(r.supplyM * 10) / 10, networkM: Math.round(r.networkM * 10) / 10,
      })),
      canopyBoards: canopyBoards().map((b) => ({
        canopy: b.canopy, loadKw: b.loadKw, archKva: Math.round(b.archKva * 100) / 100, feedM: Math.round(b.feedM * 10) / 10,
        conductor: b.conductor, dropPct: Math.round(b.dropPct * 100) / 100, fibreM: Math.round(b.netM * 10) / 10,
      })),
      // The arrival inspection arch's supply from the nearest canopy board, its network and its road conduits (siteArch.ts,
      // 2026-12-01). The arch is a bought machine with no CAD of its own; this is its site interface.
      arrivalArch: (() => {
        const f = archFeed();
        return {
          board: f.board, loadKva: Math.round(f.loadKva * 100) / 100, feedM: Math.round(f.feedM * 10) / 10, conductor: f.conductor,
          designAmps: Math.round(f.designAmps * 10) / 10, dropPct: Math.round(f.dropPct * 100) / 100,
          networkM: Math.round(f.networkM * 10) / 10,
          roadConduits: f.roadConduits.map((c) => ({ to: c.to, m: Math.round(c.m * 100) / 100 })),
        };
      })(),
      // The exit inspection arch's supply, network and road conduits (siteArch.exitArchFeed, 2026-12-04): the same machine
      // over the outbound lane inside the west gate.
      exitArch: (() => {
        const f = exitArchFeed();
        return {
          board: f.board, loadKva: Math.round(f.loadKva * 100) / 100, feedM: Math.round(f.feedM * 10) / 10, conductor: f.conductor,
          designAmps: Math.round(f.designAmps * 10) / 10, dropPct: Math.round(f.dropPct * 100) / 100,
          networkM: Math.round(f.networkM * 10) / 10,
          roadConduits: f.roadConduits.map((c) => ({ to: c.to, m: Math.round(c.m * 100) / 100 })),
        };
      })(),
      vacuumMains: vacuumMains().map((v) => ({ canopy: v.canopy, routeM: Math.round(v.routeM * 10) / 10 })),
      // Each fast-charger canopy's safety controller, in its board, and its cables (siteGuard.ts, 2026-12-04): a safety
      // link to each charger cabinet (the charge arm's CHG-SLK), a stop cable to each clean arm (the clean arm's CLN-SST)
      // and a cable to each row-end scanner, for the 2 robots' cable schedules.
      canopySafety: (() => {
        const g = canopyGuardPlant();
        const r1 = (v: number) => Math.round(v * 10) / 10;
        return {
          controllers: g.controllers.map((c) => ({ canopy: c.canopy, links: c.links, armStops: c.armStops, rowEnds: c.rowEnds })),
          links: g.links.map((l) => ({ stall: l.stall, canopy: l.canopy, cableM: r1(l.cableM) })),
          armStops: g.armStops.map((a) => ({ stall: a.stall, canopy: a.canopy, cableM: r1(a.cableM) })),
          rowEnds: g.rowEnds.map((x) => ({ scanner: x.scannerId, canopy: x.canopy, cableM: r1(x.cableM) })),
          crossings: g.paths.filter((p) => p.crossesCabinets).map((p) => ({
            scanner: p.scannerId, from: p.wiredAt, to: p.stall, siteM: r1(p.siteM),
          })),
        };
      })(),
      // Each service bay's OTTO-TIRE feed from TX-AUX and its fibre from the office (siteService.ts, 2026-11-17), for the
      // tire bay's cable schedule: its site runs and its cabinet's short-circuit rating.
      serviceBays: serviceBayFeeds().map((f) => ({
        bay: f.bay, feedM: Math.round(f.feedM * 10) / 10, fibreM: Math.round(f.netM * 10) / 10, conductor: f.conductor,
        designAmps: Math.round(f.designAmps * 10) / 10, dropPct: Math.round(f.dropPct * 100) / 100, faultKa: Math.round(f.faultKa * 100) / 100,
      })),
    },
  };
}

export type CadSpec = ReturnType<typeof cadSpec>;
