import { create } from 'zustand';

export interface SimulationConfig {
  // Fleet
  activeFleetSize: number;
  fleetType: string;
  fleetArrivalPattern: string;
  fleetPriorityLevel: string;
  dcfcBlockStart: string;
  dcfcBlockEnd: string;
  avgBatterySocArrival: number;
  /**
   * How full a charge fills a pack. 100 by founder rule (2026-08-13) and mirrors
   * `ottoq_default_target_soc()` in otto-q-core.
   *
   * NOT the same question as `deployFloorSocPct`. This one used to answer both,
   * which meant a single number had two different correct values: 100 as the fill
   * target in ArrivalGenerator, 90 as the readiness bar in KPICalculator.
   */
  targetSocDeparture: number;
  /**
   * A car below this is offered a top-off and is not counted departure-ready.
   * 90 by founder rule; mirrors `topoff_threshold_soc` / `deploy_floor_soc`.
   */
  deployFloorSocPct: number;
  avgBatteryCapacity: number;
  dcfcVsL2Ratio: number; // 0-100, percentage preferring DCFC

  // Consumer/VIP
  activeConsumerMembers: number;
  tierCore: number;
  tierConcierge: number;
  tierElite: number;
  consumerArrivalDist: string;
  consumerAvgSoc: number;
  vipOverrideFreq: number;
  conciergeRate: number;

  // Infrastructure
  dcfcCount: number;
  l2Count: number;
  dcfcPowerPerStall: number;
  l2PowerPerStall: number;
  washBayCount: number;
  stagingStalls: number;
  serviceBayCount: number;
  solarCanopy: number;
  bessCapacity: number;
  bessPower: number;
  utilityService: number;

  // Service Times
  dcfcChargeTime: number;
  l2ChargeTime: number;
  exteriorWash: number;
  interiorDetail: number;
  lightMaintenance: number;
  checkInTime: number;
  stallTransition: number;
  turnaroundMode: string;

  // Environment
  weather: string;
  congestionOverride: string;
  equipmentFailureRate: number;
  staffingLevel: number;
  ottoQAlgorithm: string;
  demandResponseMode: boolean;
  bessStrategy: string;
  energyRate: number;
  demandCharge: number;
}

/** The cockpit's side-panel tabs (see TabBar for what each one answers). */
export type CockpitTab = 'background' | 'controls' | 'ottoq' | 'agent' | 'kpis' | 'history' | 'world' | 'copilot' | 'value' | 'research' | 'robotics' | 'power' | 'capacity';

interface SimulationState {
  status: 'idle' | 'running' | 'paused';
  simTime: number;
  /** True while a LIVE backend run owns the clock. TwinMotionDriver publishes
   *  `simTime` from the snapshot's own sim clock in twin mode; before this the
   *  clock was FROZEN at its 50400 default (tick() has no caller and setSimTime
   *  was only ever reached from the scrub slider), which is why every
   *  OTTO-CHARGE ARM sat 'stowed' forever — its phase is a function of
   *  simTime - serviceStartTime, and a constant clock yields a constant phase.
   *  The scrub slider is a MANUAL clock and would fight the live one, so the
   *  BottomBar disables it while this is true. */
  simClockLive: boolean;
  simSpeed: number;
  isPanelOpen: boolean;
  /** The side panel opened to the full width of the viewport, covering the depot view
   *  (the expand button in its header; Esc or the same button returns it to 420 px). */
  isPanelExpanded: boolean;
  activeTab: CockpitTab;
  config: SimulationConfig;
  viewMode: '2d' | '3d' | 'photoreal';
  controlsLocked: boolean;
  setStatus: (status: SimulationState['status']) => void;
  setViewMode: (mode: '2d' | '3d' | 'photoreal') => void;
  togglePanel: () => void;
  setPanelExpanded: (expanded: boolean) => void;
  togglePanelExpanded: () => void;
  setActiveTab: (tab: SimulationState['activeTab']) => void;
  setSimSpeed: (speed: number) => void;
  setSimTime: (time: number) => void;
  /** Publish the LIVE backend clock (seconds since depot-local midnight) and
   *  mark the clock as driven. Separate from setSimTime so the manual scrub and
   *  the live feed can never be confused for one another. */
  setLiveSimTime: (time: number) => void;
  /** Hand the clock back to manual control (leaving twin mode). */
  releaseLiveSimTime: () => void;
  tick: () => void;
  updateConfig: (partial: Partial<SimulationConfig>) => void;
  resetConfig: () => void;
  setControlsLocked: (locked: boolean) => void;
}

const defaultConfig: SimulationConfig = {
  activeFleetSize: 50,
  fleetType: 'Ride-hail',
  fleetArrivalPattern: 'Staggered Blocks',
  fleetPriorityLevel: 'Always Priority',
  dcfcBlockStart: '14:00',
  dcfcBlockEnd: '17:00',
  avgBatterySocArrival: 25,
  targetSocDeparture: 100,
  deployFloorSocPct: 90,
  avgBatteryCapacity: 75,
  dcfcVsL2Ratio: 30,

  activeConsumerMembers: 100,
  tierCore: 65,
  tierConcierge: 25,
  tierElite: 10,
  consumerArrivalDist: 'Evening',
  consumerAvgSoc: 35,
  vipOverrideFreq: 5,
  conciergeRate: 3,

  dcfcCount: 10,
  l2Count: 30,
  dcfcPowerPerStall: 200,
  l2PowerPerStall: 11.5,
  washBayCount: 3,
  stagingStalls: 115,
  serviceBayCount: 2,
  solarCanopy: 500,
  bessCapacity: 2,
  bessPower: 1,
  utilityService: 4,

  dcfcChargeTime: 25,
  l2ChargeTime: 4,
  exteriorWash: 10,
  interiorDetail: 30,
  lightMaintenance: 45,
  checkInTime: 2,
  stallTransition: 2,
  turnaroundMode: 'Standard',

  weather: 'Clear',
  congestionOverride: 'Medium',
  equipmentFailureRate: 2,
  staffingLevel: 4,
  ottoQAlgorithm: 'Priority-Weighted',
  demandResponseMode: false,
  bessStrategy: 'Peak Shave',
  energyRate: 0.12,
  demandCharge: 14,
};

export const useSimulationStore = create<SimulationState>((set) => ({
  status: 'idle',
  simTime: 50400,
  simClockLive: false,
  simSpeed: 10,
  isPanelOpen: true,
  isPanelExpanded: false,
  // The cockpit opens on Background, desktop and phone (Chase, 2026-10-07: "if you open,
  // the tabs background is first, so you immediately start reading"). A run starts from
  // the top bar's Start (RunTransport); every control is still on the Control tab.
  activeTab: 'background',
  config: { ...defaultConfig },
  viewMode: '2d',
  controlsLocked: false,
  setStatus: (status) => set({ status }),
  setViewMode: (mode) => set({ viewMode: mode }),
  // Closing the panel also leaves full width: reopened, it comes back at its normal size.
  togglePanel: () => set((s) => ({ isPanelOpen: !s.isPanelOpen, isPanelExpanded: false })),
  // Expanding opens a closed panel: a full-width panel of nothing is not a state.
  setPanelExpanded: (isPanelExpanded) => set(isPanelExpanded ? { isPanelExpanded, isPanelOpen: true } : { isPanelExpanded }),
  togglePanelExpanded: () => set((s) => (s.isPanelExpanded ? { isPanelExpanded: false } : { isPanelExpanded: true, isPanelOpen: true })),
  setActiveTab: (activeTab) => set({ activeTab }),
  setSimSpeed: (simSpeed) => set({ simSpeed }),
  setSimTime: (simTime) => set({ simTime: Math.max(0, Math.min(86399, simTime)) }),
  setLiveSimTime: (simTime) =>
    set({ simTime: Math.max(0, Math.min(86399, simTime)), simClockLive: true }),
  releaseLiveSimTime: () => set({ simClockLive: false }),
  tick: () => set((s) => ({ simTime: (s.simTime + s.simSpeed) % 86400 })),
  updateConfig: (partial) => set((s) => ({ config: { ...s.config, ...partial } })),
  resetConfig: () => set({ config: { ...defaultConfig }, simSpeed: 10, status: 'idle', simTime: 50400, simClockLive: false, controlsLocked: false }),
  setControlsLocked: (controlsLocked) => set({ controlsLocked }),
}));
