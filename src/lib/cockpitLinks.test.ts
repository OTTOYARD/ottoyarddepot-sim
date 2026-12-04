import { describe, expect, it } from 'vitest';
import {
  cockpitBaseUrl, cockpitUrl, fleetOwnersFromCards, isLiveRunStatus, pulseRobotsUrl, robotFromSearch, runFromSearch, tabFromSearch,
  type LinkRobot, type LinkTab,
} from './cockpitLinks';
import type { CockpitTab } from '@/store/simulationStore';
import { ROBOT_KEYS, type RobotKey } from '@/lib/robotics/catalog';

const RUN = '4b09c1de-0000-4000-8000-000000000001';
const WAYMO = '22222222-2222-2222-2222-222222222222';

describe('cockpit links', () => {
  it('defaults to the live hosts and honours the env override', () => {
    expect(cockpitBaseUrl('orchestrav', {})).toBe('https://ottoyard-orchestra-av.lovable.app');
    expect(cockpitBaseUrl('pulse', {})).toBe('https://ottoyard-otto-pulse.lovable.app');
    expect(cockpitBaseUrl('pulse', { VITE_PULSE_URL: 'http://localhost:5174' })).toBe('http://localhost:5174');
    expect(cockpitBaseUrl('orchestrav', { VITE_ORCHESTRAV_URL: '  ' })).toBe('https://ottoyard-orchestra-av.lovable.app');
  });

  it('pins OrchestrAV to the run and the owner', () => {
    const u = new URL(cockpitUrl('orchestrav', { runId: RUN, owner: WAYMO, env: {} }));
    expect(u.origin).toBe('https://ottoyard-orchestra-av.lovable.app');
    expect(Object.fromEntries(u.searchParams)).toEqual({ source: 'twin', run: RUN, owner: WAYMO });
  });

  it('never sends an owner to PULSE, which shows every owner', () => {
    const u = new URL(cockpitUrl('pulse', { runId: RUN, owner: WAYMO, embed: true, env: {} }));
    expect(Object.fromEntries(u.searchParams)).toEqual({ source: 'twin', run: RUN, embed: '1' });
  });

  it('reads only a well-formed run from the back link', () => {
    expect(runFromSearch(`?source=twin&run=${RUN.toUpperCase()}`)).toBe(RUN);
    expect(runFromSearch('?run=latest')).toBeNull();
    expect(runFromSearch('')).toBeNull();
  });

  it('opens the twin on a tab and a machine a cockpit names, and on nothing it does not know', () => {
    expect(tabFromSearch('?tab=robotics&robot=clean_arm')).toBe('robotics');
    expect(robotFromSearch('?tab=robotics&robot=clean_arm')).toBe('clean_arm');
    expect(tabFromSearch('?tab=settings')).toBeNull();
    expect(robotFromSearch('?robot=forklift')).toBeNull();
    expect(tabFromSearch('')).toBeNull();
    expect(robotFromSearch('?tab=robotics')).toBeNull();
    for (const k of ROBOT_KEYS) expect(robotFromSearch(`?robot=${k}`)).toBe(k);
    // the cockpits still link with the first tire machine's key: it opens the machine that replaced it
    expect(robotFromSearch('?tab=robotics&robot=tire_bay')).toBe('tire_cell');
    // the link's tabs and machines are the store's and the catalog's, both ways (a compile error when they part)
    const tabs: [LinkTab] extends [CockpitTab] ? ([CockpitTab] extends [LinkTab] ? true : never) : never = true;
    const robots: [LinkRobot] extends [RobotKey] ? ([RobotKey] extends [LinkRobot] ? true : never) : never = true;
    expect(tabs && robots).toBe(true);
  });

  it('opens OTTO-PULSE on its Robots tab, pinned to the run only while one is live', () => {
    expect(pulseRobotsUrl(RUN, {})).toBe(`https://ottoyard-otto-pulse.lovable.app/?source=twin&run=${RUN}&tab=robots`);
    expect(pulseRobotsUrl(null, {})).toBe('https://ottoyard-otto-pulse.lovable.app/?tab=robots');
    expect(pulseRobotsUrl(undefined, { VITE_PULSE_URL: 'http://localhost:8081' })).toBe('http://localhost:8081/?tab=robots');
  });

  it('treats only running, active and paused as live', () => {
    expect(['running', 'ACTIVE', 'paused'].every(isLiveRunStatus)).toBe(true);
    expect(['completed', 'stopped', '', null, undefined].some(isLiveRunStatus)).toBe(false);
  });
});

describe('fleet owners from depot cards', () => {
  it('counts vehicles per operator, largest first, and skips cards with no operator', () => {
    const cards = {
      vehicles: [
        { operator: { id: 'b', name: 'Tesla Robotaxi TN' } },
        { operator: { id: 'a', name: 'Waymo Nashville' } },
        { operator: { id: 'a', name: 'Waymo Nashville' } },
        { operator: null },
        {},
      ],
    };
    expect(fleetOwnersFromCards(cards)).toEqual([
      { id: 'a', name: 'Waymo Nashville', vehicles: 2 },
      { id: 'b', name: 'Tesla Robotaxi TN', vehicles: 1 },
    ]);
  });

  it('returns nothing, never a guess, for a malformed payload', () => {
    expect(fleetOwnersFromCards(null)).toEqual([]);
    expect(fleetOwnersFromCards({ vehicles: 'x' })).toEqual([]);
  });
});
