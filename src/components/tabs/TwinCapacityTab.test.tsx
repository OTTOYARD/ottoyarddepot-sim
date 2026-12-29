// ============================================================================
// TwinCapacityTab.test.tsx — the Capacity tab draws the research lab's capacity curve, and says it is not live.
//
// The curve is a fixture in the shape of otto-q-core lab/research/p4_max_throughput/capacity_curve.json (two fleet sizes,
// made-up numbers: __fixtures__/capacityCurve.twoFleets.json). No network.
//
// What is asserted, and why:
//   1. The banner heads the tab whatever the feed says.
//   2. A curve in the research feed wins over the bundled reading, and the tab says which it drew and when, in CT.
//   3. The verdict tiles and the table carry the lab's numbers, ranges across seeds, each fleet size with its verdict in
//      words (never colour alone).
//   4. With the feed down or empty it draws the bundled reading when there is one, and otherwise says there is no
//      reading yet: it never shows a withdrawn number.
//   5. It is reachable: the last tab in the bar, marked with the flask; the side panel draws it.
// ============================================================================
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const { researchFeed } = vi.hoisted(() => ({ researchFeed: vi.fn() }));
vi.mock('@/lib/ottoTwin', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ottoTwin')>();
  return { ...actual, twin: { ...actual.twin, researchFeed } };
});
vi.mock('@/components/cockpit/OperatorConsole', () => ({ OperatorConsole: () => <div data-testid="tab-controls" /> }));
vi.mock('@/components/tabs/TwinKpisTab', () => ({ TwinKpisTab: () => <div /> }));
vi.mock('@/components/tabs/TwinHistoryTab', () => ({ TwinHistoryTab: () => <div /> }));
vi.mock('@/components/tabs/TwinCopilotTab', () => ({ TwinCopilotTab: () => <div /> }));
vi.mock('@/components/tabs/WorldContractTab', () => ({ WorldContractTab: () => <div /> }));
vi.mock('@/components/tabs/TwinOttoQTab', () => ({ TwinOttoQTab: () => <div /> }));
vi.mock('@/components/tabs/TwinAgentTab', () => ({ TwinAgentTab: () => <div /> }));
vi.mock('@/components/tabs/TwinValueTab', () => ({ TwinValueTab: () => <div /> }));
vi.mock('@/components/tabs/TwinBackgroundTab', () => ({ TwinBackgroundTab: () => <div data-testid="tab-background" /> }));
vi.mock('@/components/tabs/TwinRoboticsTab', () => ({ TwinRoboticsTab: () => <div /> }));
vi.mock('@/components/tabs/TwinPowerTab', () => ({ TwinPowerTab: () => <div /> }));

import fixture from './__fixtures__/capacityCurve.twoFleets.json';
import { BUNDLED_CURVE, TwinCapacityTab } from './TwinCapacityTab';
import { TabBar } from '@/components/layout/TabBar';
import { SidePanel } from '@/components/layout/SidePanel';
import { CAPACITY_SLUG } from '@/lib/capacity';
import type { ResearchFeed } from '@/lib/ottoTwin';
import { useSimulationStore } from '@/store/simulationStore';

const FEED: ResearchFeed = {
  depot_id: '11111111-1111-1111-1111-111111111111',
  read_at: '2026-12-29T04:00:00Z',
  findings: [{
    slug: CAPACITY_SLUG, phase: 'P4', item: 'P4.1', kind: 'measurement', status: 'measured', title: 'Capacity', summary: 's',
    metrics: { curve: fixture }, evidence: null, run_ids: [], measured_at: '2026-12-29T03:00:00Z', updated_at: '2026-12-29T03:00:00Z',
  }],
};
const BANNER = 'Research. Not live. Lab days on a private copy of the engine, at fleet sizes the live depot does not hold. Nothing here changes the depot.';
const row = (fleet: number) => screen.getAllByTestId('capacity-row').find((r) => r.dataset.fleet === String(fleet))!;

// jsdom has no ResizeObserver, which the charts' containers ask for. The charts themselves are not asserted here.
class NoResize { observe() {} unobserve() {} disconnect() {} }
vi.stubGlobal('ResizeObserver', NoResize);

beforeEach(() => {
  researchFeed.mockReset();
  useSimulationStore.setState({ isPanelOpen: true, isPanelExpanded: false, activeTab: 'background' });
});
afterEach(cleanup);

describe('the curve from the research feed', () => {
  it('draws the banner, says where the reading came from, and gives the verdict', async () => {
    researchFeed.mockResolvedValue(FEED);
    render(<TwinCapacityTab />);
    expect(await screen.findByText(/from the research feed/)).toBeTruthy();
    expect(screen.getByTestId('capacity-banner')).toHaveTextContent(BANNER);
    expect(screen.getByTestId('capacity-read')).toHaveTextContent(
      '4 lab days · 24 h from 6 AM Central, 5-minute ticks · read Dec 28, 9:00 PM CT · from the research feed',
    );
    expect(screen.getByTestId('capacity-tile-comfortable')).toHaveTextContent('116 cars');
    expect(screen.getByTestId('capacity-tile-comfortable')).toHaveTextContent('418–430 visits that day');
    expect(screen.getByTestId('capacity-tile-broken')).toHaveTextContent('200 cars');
    expect(screen.getByTestId('capacity-tile-most')).toHaveTextContent('655');
    expect(screen.getByTestId('capacity-tile-best30')).toHaveTextContent('44 cars');
    expect(screen.getByTestId('capacity-saturated')).toHaveTextContent('1,008 visits');
    expect(screen.getByTestId('capacity-saturated')).toHaveTextContent('a ceiling, not a forecast');
  });

  it('lists every fleet size with its verdict in words and its ranges across seeds', async () => {
    researchFeed.mockResolvedValue(FEED);
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getAllByTestId('capacity-row')).toHaveLength(2);
    expect(within(row(116)).getByTestId('capacity-band')).toHaveTextContent('Comfortable');
    expect(within(row(200)).getByTestId('capacity-band')).toHaveTextContent('Broken');
    expect(row(200)).toHaveTextContent('640–655');
    expect(row(200)).toHaveTextContent('55–61%');
    expect(row(200)).toHaveTextContent('25–30 / 130–150 min');
    expect(row(116)).toHaveTextContent('0 / 25–30 min');
  });

  it('shows one fleet size at a time for the day shape: the first that is not comfortable, then the one picked', async () => {
    researchFeed.mockResolvedValue(FEED);
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByText('One day at 200 cars, half hour by half hour')).toBeTruthy();
    // what the 30 posts were doing while cars waited: every part named with its count, not colour alone
    expect(screen.getByTestId('capacity-posts')).toHaveTextContent('Charging22.5');
    expect(screen.getByTestId('capacity-posts')).toHaveTextContent('Car on the post, not charging4.2');
    expect(screen.getByTestId('capacity-posts')).toHaveTextContent('Out after a fault2.9');
    fireEvent.click(within(screen.getByRole('group', { name: 'Fleet size' })).getByRole('button', { name: '116' }));
    expect(screen.getByText('One day at 116 cars, half hour by half hour')).toBeTruthy();
    expect(screen.getByTestId('capacity-posts-none')).toHaveTextContent('never reached 5 cars');
  });
});

describe('without the feed', () => {
  it('says there is no reading yet when neither the feed nor the app carries one, and shows no number', async () => {
    researchFeed.mockRejectedValue(new Error('network down'));
    render(<TwinCapacityTab />);
    expect(BUNDLED_CURVE).toBeNull();
    expect(await screen.findByTestId('capacity-empty')).toHaveTextContent('No capacity reading yet.');
    expect(screen.getByTestId('capacity-banner')).toHaveTextContent(BANNER);
    expect(screen.queryAllByTestId('capacity-row')).toHaveLength(0);
    expect(screen.queryByTestId('capacity-tile-comfortable')).toBeNull();
  });
});

describe('navigation', () => {
  it('is the last tab, marked with the flask, and the side panel draws it', async () => {
    researchFeed.mockResolvedValue(FEED);
    const { unmount } = render(<TabBar />);
    const tabs = screen.getAllByRole('button');
    expect(tabs[tabs.length - 1].textContent).toBe('Capacity');
    expect(tabs[tabs.length - 1].querySelector('svg')).not.toBeNull();
    unmount();

    render(<SidePanel />);
    expect(screen.queryByTestId('capacity-banner')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Capacity' }));
    expect(useSimulationStore.getState().activeTab).toBe('capacity');
    expect(await screen.findByTestId('capacity-banner')).toBeTruthy();
  });
});
