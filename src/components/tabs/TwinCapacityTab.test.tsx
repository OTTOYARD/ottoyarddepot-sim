// ============================================================================
// TwinCapacityTab.test.tsx: the Capacity tab draws the research lab's capacity table, and says it is simulated.
//
// The table is a fixture in the shape of otto-q-core lab/research/p4_max_throughput/capacity.json, with made-up numbers: one fleet for
// the whole week (__fixtures__/capacity.week.json), and the older shape with two kinds of day (capacity.twoKinds.json). No network.
//
// What is asserted, and why:
//   1. The banner heads the tab whatever the feed says.
//   2. A table in the research feed wins over the bundled reading, and the tab says which it drew and when, in CT.
//   3. Each kind of day gives its largest fleet, on how many of the fast model's days it holds, the size at which fewer than 1 car
//      a day waits over the standard, and the size at which it no longer holds. A kind with none says so. A mild week and a whole year
//      have their own size and curve. A table from before the fast model's days reads as it did.
//      In a table with one fleet for the week, a season with no day in the full twin says so, each day of the week has its count, and a
//      run of three days is three rows and three buttons.
//   4. A row is one lab day with its run, and says in words whether it meets the standard (never colour alone).
//   5. With the feed down or empty it draws the bundled reading when there is one, and otherwise says there is no
//      reading yet: it never shows a withdrawn number.
//   6. It is reachable: the last tab in the bar, marked with the flask; the side panel draws it.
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

import fixture from './__fixtures__/capacity.twoKinds.json';
import week from './__fixtures__/capacity.week.json';
import allYear from './__fixtures__/capacity.allYear.json';
import bundled from '@/data/capacity.json';
import { BUNDLED, TwinCapacityTab } from './TwinCapacityTab';
import { TabBar } from '@/components/layout/TabBar';
import { SidePanel } from '@/components/layout/SidePanel';
import { DAYS } from '@/day/days';
import { CAPACITY_SLUG, chanceCurve, readCapacity } from '@/lib/capacity';
import type { ResearchFeed } from '@/lib/ottoTwin';
import { useSimulationStore } from '@/store/simulationStore';

const FEED: ResearchFeed = {
  depot_id: '11111111-1111-1111-1111-111111111111',
  read_at: '2026-12-30T04:00:00Z',
  findings: [{
    slug: CAPACITY_SLUG, phase: 'P4', item: 'P4.1', kind: 'measurement', status: 'measured', title: 'Capacity', summary: 's',
    metrics: { capacity: fixture }, evidence: null, run_ids: [], measured_at: '2026-12-30T03:00:00Z', updated_at: '2026-12-30T03:00:00Z',
  }],
};
const BANNER = 'Research. Simulated. Not live. The lab ran these days on a private copy of the engine, with more cars than the live depot has. Nothing here changes the depot.';
const kind = (k: string) => screen.getAllByTestId('capacity-kind').find((b) => b.dataset.kind === k)!;
const row = (run: string) => screen.getAllByTestId('capacity-row').find((r) => r.dataset.run!.startsWith(run))!;

// jsdom has no ResizeObserver, which the charts' containers ask for. The charts themselves are not asserted here.
class NoResize { observe() {} unobserve() {} disconnect() {} }
vi.stubGlobal('ResizeObserver', NoResize);

beforeEach(() => {
  researchFeed.mockReset();
  useSimulationStore.setState({ isPanelOpen: true, isPanelExpanded: false, activeTab: 'background' });
});
afterEach(cleanup);

describe('the table from the research feed', () => {
  beforeEach(async () => {
    researchFeed.mockResolvedValue(FEED);
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
  });

  it('draws the banner, says where the reading came from, and names the depot and the standard', () => {
    expect(screen.getByTestId('capacity-banner')).toHaveTextContent(BANNER);
    expect(screen.getByTestId('capacity-read')).toHaveTextContent('8 simulated days of 24 hours in the full twin, and 3,160 in the lab\'s fast model. Read Dec 29, 9:00 PM CT, from the research feed.');
    expect(screen.getByTestId('capacity-view')).toHaveTextContent('30 fast chargers, 3 wash bays and 2 service bays. The standard: at least 95 of 100 charges, and at least 95 of 100 washes, start within 30 minutes. The time starts when the car is at the depot and is free for the job. Each day of the week must meet it at least 95 times in 100. Each number is the largest fleet tested that meets it.');
  });

  it('gives each kind of day its largest fleet, and says when no fleet tested meets the standard', () => {
    expect(kind('mild weekday')).toHaveTextContent('Mild weekday, 19.8 °C averageThe standard holds on 47 of 48 days. At 510 cars it holds on 31 of 48 days. At 310 cars, fewer than 1 car a day waits more than 30 minutes. 451 visits a day. Average wait for a charger 2 min, over 2 days of the full twin. In the 2 days of the full twin with 410 cars, the longest wait for any job was 27 min.410 cars');
    expect(kind('January Saturday')).toHaveTextContent('No fleet tested meets the standard.—');
  });

  it('draws the wait from the fast model, up to just past the size that fails, and says whose days they are', () => {
    expect(screen.getByTestId('capacity-wait')).toHaveTextContent('Minutes from the gate until the car has its charger, for each fleet size. If a car first waits in the city for a charger, those minutes count too. The average of at least 48 days for each size, from the fast model.');
    expect(chanceCurve(readCapacity(fixture)!.days[0]).map((c) => c.fleet)).toEqual([110, 310, 410, 510]);
    fireEvent.click(kind('January Saturday'));       // no fast-model days for this kind: the full twin's own
    expect(screen.getByTestId('capacity-wait')).not.toHaveTextContent('fast model');
  });

  it('gives the fleet for every day of a mild week, and the share of a year that each size holds', () => {
    expect(screen.getByTestId('capacity-week')).toHaveTextContent('310 cars on every day of a mild week.');
    const y = screen.getByTestId('capacity-year');
    expect(y).toHaveTextContent('The fast model ran the 365 days of a Nashville year.');
    expect(y).toHaveTextContent('Rain makes the drives home later. It does not send a car home for a sensor clean.');
    expect(y).toHaveTextContent('310 cars is the largest fleet in this test that meets the standard on at least 95 of 100 days (96.2%). 410 cars meet it on 58.9% of the days.');
    // from the last size that holds each day to the first that holds none
    expect(within(y).getByRole('img').getAttribute('aria-label')).toBe('260 cars: 99.7%, 310 cars: 96.2%, 360 cars: 84.1%, 410 cars: 58.9%, 460 cars: 22.2%, 510 cars: 0%');
  });

  it('shows what the cars do in the day, for the fleet picked', () => {
    expect(screen.getByText('What 410 cars do in 24 hours')).toBeTruthy();
    expect(screen.getByTestId('capacity-hours')).toHaveTextContent('Out, for riders76%');
    expect(screen.getByTestId('capacity-hours')).toHaveTextContent('Waits for a job0.5%');
    expect(screen.getByText(/A car can take a rider 93% of the day/)).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'Fleet size' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['310', '410', '410, other day', '510']);
    fireEvent.click(within(screen.getByRole('group', { name: 'Fleet size' })).getByRole('button', { name: '510' }));
    expect(screen.getByText('What 510 cars do in 24 hours')).toBeTruthy();
  });

  it('gives the service bays their own line, over all days of the kind', () => {
    expect(screen.getByTestId('capacity-bay')).toHaveTextContent('The service bays had 38 jobs for repairs, tires and due upkeep in all these days. 92.1% started within 30 minutes. The longest wait was 64 min. OTTO-Q also did 12 upkeep jobs early, in an empty bay.');
    fireEvent.click(kind('January Saturday'));
    expect(screen.queryByTestId('capacity-bay')).toBeNull();
  });

  it('gives the long calculation of the service bays, and says where they reach the limit', () => {
    const b = screen.getByTestId('capacity-bays');
    expect(b).toHaveTextContent('The 2 service bays');
    expect(b).toHaveTextContent('So the lab calculated 1,500 days of the bays alone.');
    expect(b).toHaveTextContent('The bays meet the standard up to about 450 cars. With more cars, more than 5 of 100 jobs wait more than 30 minutes.');
    // a size at which the bays cannot keep up has no share to draw
    expect(within(b).getByRole('img').getAttribute('aria-label')).toBe('310 cars: 0.6 of 100, 410 cars: 3.1 of 100, 510 cars: 7.9 of 100');
  });

  it('gives the energy of the day and the power of its highest quarter hour', () => {
    expect(screen.getByTestId('capacity-energy')).toHaveTextContent('The chargers give the cars 27.1 MWh in the day. In their highest quarter hour they give 2.4 MW.');
  });

  it('shows the kind of day picked', () => {
    fireEvent.click(kind('January Saturday'));
    expect(screen.getByText('Wait for a charger, January Saturday')).toBeTruthy();
    expect(screen.getByText('What 210 cars do in 24 hours')).toBeTruthy();
    expect(screen.queryByTestId('capacity-others')).toBeNull();
  });

  it('gives other rules, many cars at once, and what the days assume', () => {
    expect(screen.getByTestId('capacity-others')).toHaveTextContent('Charged to 90%510 cars: 1 day meets it');
    expect(screen.getByTestId('capacity-others')).toHaveTextContent('Battery only310 cars: does not meet it');
    expect(screen.getByTestId('capacity-surge')).toHaveTextContent('with 410 cars in the fleet');
    // two bursts are not a line: each is a sentence
    expect(screen.getByTestId('capacity-surge')).toHaveTextContent('31 cars: the average wait is 4 min and the longest is 28 min. 100% of them start within 30 minutes.');
    expect(screen.getByTestId('capacity-assumes')).toHaveTextContent('Each car drives 145 miles a day.');
  });

  it('gives the most cars that can come home at once, for each fleet size', () => {
    const o = screen.getByTestId('capacity-at-once');
    expect(o).toHaveTextContent('The fast model ran 24 days for each fleet size.');
    expect(within(o).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))).toEqual([['210', '30'], ['310', '20'], ['410', 'fewer than 10']]);
  });

  it('says where the answer is the same for many fleets, and how few can come at the worst hour', async () => {
    expect(screen.queryByTestId('capacity-worst-hour')).toBeNull();
    cleanup();
    const at_once = { ...fixture.at_once, most: [{ fleet: 210, cars: 20 }, { fleet: 310, cars: 20 }, { fleet: 410, cars: 10 }] };
    const any_hour = { tried: [5, 10, 15], rows: [0, 3, 6].map((hour) => ({ hour })), least: [{ fleet: 310, day: 'wednesday', within_30: 15 }, { fleet: 310, day: 'saturday', within_30: 0 }, { fleet: 410, day: 'wednesday', within_30: 5 }] };
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...fixture, at_once, any_hour } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-at-once')).toHaveTextContent('From 210 to 310 cars, the answer is the same: 20 at once.');
    expect(screen.getByTestId('capacity-worst-hour')).toHaveTextContent('Other hours have less room. The fast model tried 3 hours of a day. With 310 cars, the most at the worst hour is 15 on a Wednesday and fewer than 5 on a Saturday.');
  });

  it('gives the day with a transformer that failed, beside the same day without the failure', async () => {
    const o = screen.getByTestId('capacity-outage');
    expect(o).toHaveTextContent('4 of 30 chargers stop from 4:59 PM to 8:59 PM Central, with 410 cars in the fleet. This is one day of the full twin, run 000000d1.');
    expect(o).toHaveTextContent('94.2% of the charges of the day still start within 30 minutes. Without the failure it is 99.7%. The longest wait is 77 min, not 40 min.');
    // a day of an older set of rules says so, and so does a fleet above the limit (310 cars in this table)
    expect(screen.getByTestId('capacity-older').textContent).toBe('410 cars are more than the limit of 310 cars.');
    cleanup();
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...fixture, rules: 10, outage: [{ ...fixture.outage[0], rules: 5 }] } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-older').textContent).toBe('This day ran under older rules of the lab. 410 cars are more than the limit of 310 cars.');
  });

  it('says which fleets a failure leaves within the standard, from the fast model', () => {
    expect(screen.getByTestId('capacity-broken')).toHaveTextContent('The fast model ran 24 days with a failure for each fleet size. These fleets still meet the standard on that day:With one transformer out for 4 hours: a fleet of up to 310 cars.With every charger out for 1 hour: no fleet of 210 cars or more.');
    expect(readCapacity({ ...fixture, when_broken: [{ ...fixture.when_broken[0], holds: 410 }] })!.broken).toEqual([{ what: 'one transformer out for 4 hours', days: 24, holds: 410, least: 210, most: 410 }]);
  });

  it('gives what each way of calling the cars home can hold, and leaves out a way with no size', () => {
    const p = screen.getByTestId('capacity-planning');
    expect(p).toHaveTextContent('The largest fleet that meets the standard in a mild weekday. Only the way to call the cars home changes. The fast model ran at least 24 days for each size near the limit.');
    expect(within(p).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['The software today110 cars', 'A car comes home near 10% battery310 cars', 'OTTO-Q also calls cars early410 cars']);
  });

  it('lists every day with its run and its verdict in words', () => {
    expect(screen.getAllByTestId('capacity-row')).toHaveLength(8);
    expect(within(row('000000a2')).getByTestId('capacity-verdict')).toHaveTextContent('Meets it');
    expect(row('000000a2')).toHaveTextContent('over 99.9%');      // one late job in 3,000 is not 100%
    expect(within(row('000000a4')).getByTestId('capacity-verdict')).toHaveTextContent('Does not');
    expect(row('000000a5')).toHaveTextContent('charged to 90%');
  });

  it('links to each recorded day, and says that they are not live', () => {
    const days = within(screen.getByRole('navigation', { name: 'Recorded lab days' }));
    expect(DAYS.length).toBeGreaterThan(0);
    expect(days.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(DAYS.map((d) => `/day.html?day=${d.name}`));
    expect(days.getAllByRole('link').map((a) => a.textContent?.trim())).toEqual(DAYS.map((d) => d.words));
    expect(days.getByText(/Simulated\. Not live\./)).toBeTruthy();
  });
});

describe('a table with one fleet for the whole week', () => {
  beforeEach(async () => {
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: week } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
  });

  it('gives each season its fleet and the day that stops it, and says when only the fast model has played it', () => {
    expect(screen.getByTestId('capacity-week')).toHaveTextContent('410 cars on every day of a mild week. Riders ask for the most cars on Friday and Saturday.');
    expect(kind('mild week')).toHaveTextContent('Mild week, 20 °C averageThe standard holds on 335 of 336 days. At 435 cars it holds on 41 of 48 Saturdays. At 410 cars, fewer than 1 car a day waits more than 30 minutes. 390 visits on a Saturday. Average wait for a charger 3.2 min, over 2 Saturdays of the full twin. In the 3 days of the full twin with 410 cars, the longest wait for any job was 44 min.410 cars');
    expect(kind('July week')).toHaveTextContent('The standard holds on 336 of 336 days. This is from the fast model alone. At 385 cars it holds on 44 of 48 Fridays.360 cars');
    expect(kind('January week')).toHaveTextContent('No fleet tested meets the standard on each day of the week. At 110 cars it holds on 43 of 48 Mondays.—');
  });

  it('says how near the limit the size for the week is, and from when the minutes count', async () => {
    cleanup();
    const all_weeks = { weeks: 432, day: 'saturday', rows: [{ fleet: 385, held_pct: 97.7 }, { fleet: 410, held_pct: 94.9 }] };
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, all_weeks, easy: { rows: [{ what: 'a car drives to the riders first, 11 to 12 minutes after each visit', largest: 385 }] } } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-week')).toHaveTextContent(
      'About 410 cars in a mild week. Riders ask for the most cars on Friday and Saturday. 410 cars is the limit: about 1 Saturday in 20 does not meet the standard. With 385 cars it is 1 in 43. This does not count the time of the drive back to the riders. With that time, the limit is 385 cars.');
    expect(screen.getByTestId('capacity-view')).toHaveTextContent('at least 95 of 100 charges, and at least 95 of 100 washes, start within 30 minutes. The time starts when the car is at the depot and is free for the job. Each day of the week must meet it at least 95 times in 100.');
  });

  it('says what else the standard asks, and what comes before the 30 minutes, when the table has it', async () => {
    expect(screen.getByTestId('capacity-view')).not.toHaveTextContent('The drive home');
    cleanup();
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, riders_pct: 97, home: { trips: 900, avg: 24.7 }, range: { ...week.range, between: 28 } } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-view')).toHaveTextContent('free for the job. The drive home comes before that. It takes 25 minutes on average. From 8 AM to 10 PM, riders must get at least 97% of the car-hours they ask for. On some very cold days, the cars cannot give that much, even with a charger for each car. The mark is then 97% of what they can give. No car can use up its battery.');
    expect(screen.getByTestId('capacity-range')).toHaveTextContent('In 28 of the 32 cases the most is between 310 and 435 cars.');
  });

  it('gives the size to plan with and the size to promise beside the most, each with its cases', () => {
    expect(screen.getByTestId('capacity-promise')).toHaveTextContent(
      'That is the most, if each input is correct. Nobody measured the inputs at a real depot yet. 360 cars is the size to plan with in mild weather. It meets the standard in 19 of 32 cases with many inputs wrong at the same time. 310 cars is the size to promise in mild weather. It meets the standard in 29 of these cases.');
    expect(screen.getByTestId('capacity-promise')).not.toHaveTextContent('Over a whole year');
  });

  it('says what the two smaller sizes do over a whole year, when the year has both of them', async () => {
    cleanup();
    const year = { ...week.year, sizes: [...week.year.sizes, { ...week.year.sizes[1], fleet: 360, days_pct: 86.4 }] };
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, year } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-promise')).toHaveTextContent('Over a whole year, 310 cars meet the standard on 91% of the days, 360 cars on 86.4%, and 410 cars on 80.4%.');
  });

  it('says on which day of the week the planner helps most, when the table counts it', async () => {
    expect(screen.getByTestId('capacity-planning')).not.toHaveTextContent('helps most');
    cleanup();
    const day = (n: number) => ({ monday: 336, friday: n + 20, saturday: n, sunday: 334 }), by_day = { fleet: 410, weeks: 336, rows: [{ way: 'planner', days_pass: day(312) }, { way: 'simple', days_pass: day(170) }, { way: 'never early', days_pass: day(91) }] };
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, planning: { ...week.planning, by_day } } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-planning')).toHaveTextContent(
      'With 410 cars, the planner helps most on a Saturday. The fast model ran the same 336 weeks for each way. With the planner, 312 of these Saturdays meet the standard. With the simple rule, 170 do. With no early call, for a charge or for a sensor clean, 91 do.');
  });

  it('leads with one size for the whole year when the table has it, and says that the plan for cold days is a proposal', async () => {
    expect(screen.queryByTestId('capacity-contract')).toBeNull();
    expect(screen.queryByTestId('capacity-all-year')).toBeNull();
    expect(screen.getByText('The largest fleet that one depot looks after')).toBeTruthy();
    cleanup();
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, all_year: allYear.all_year } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-contract')).toHaveTextContent(
      'One size for the whole year: 260 cars. A contract runs all year, so this is the size for a contract. With a plan for cold days, 260 cars miss the standard on about 3 days a year. Without the plan, they miss it on about 12 days. The plan is a proposal. In warm months, the depot can look after more cars.');
    expect(screen.getByText('The most, in a mild week')).toBeTruthy();
    const t = screen.getByTestId('capacity-all-year');
    expect(within(within(t).getAllByRole('table')[0]).getAllByRole('row').map((r) => within(r).queryAllByRole('cell').map((c) => c.textContent))).toEqual([
      [], ['210', '6.2', '0.4', '', ''], ['260 for a contract', '12.3', '2.9', '', ''], ['310', '26.1', '8.8', '4.2', '2.2']]);
    expect(screen.getByTestId('capacity-cold-plan')).toHaveTextContent(
      'The plan for cold days is a proposal. It is not agreed, and OTTO-Q does not use it. It starts when the average of a day is below 5 °C. That is about 48 days a year. OTTO-Q can then call a car early from 40% battery. These early calls begin in the evening before. A charge stops at 80%. The owner of each car must agree to that.');
    expect(screen.getByTestId('capacity-january')).toHaveTextContent('January is the hardest month. With 260 cars, 6.4 of the 12.3 missed days are January days. January meets the standard on 79 of 100 days. With the plan for cold days, it is 94 of 100.');
    expect(screen.getByTestId('capacity-strict-year')).toHaveTextContent('Here all days of the year count together. The test for a week is harder: each day of the week by itself, at least 95 times in 100. By that test, the size for the year is 210 cars. With the plan, it is 260 cars.');
    expect(screen.getByTestId('capacity-view')).toHaveTextContent('For a week, each day of the week must meet it at least 95 times in 100. For a year, all days count together. Each number is the largest fleet tested that meets it.');
    expect(screen.getByTestId('capacity-all-year-sure')).toHaveTextContent('So the fast model ran 32 cases with many inputs wrong at the same time. With the plan, 260 cars then miss 6.5 days a year in the middle case. In 1 case of 10, they miss more than 18.5. Under the rules as they are, they miss 19 days in the middle case. In 1 case of 10, they miss more than 33.');
    expect(screen.getByTestId('capacity-freezing')).toHaveTextContent(
      'The full twin ran one freezing Saturday with 310 cars, two times. Under the rules as they are, 43.2% of the charges started within 30 minutes. The longest wait was 205 min. With the plan, 99.6% started within 30 minutes, and the longest wait was 44 min. Each car came home 2.7 times that day, not 1.8.');
    expect(within(screen.getByTestId('capacity-personal')).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))).toEqual([['0', '2.9', '', '', '124'], ['25', '2.8', '11', '99.3%', '140'], ['50', '3.1', '22', '98.7%', '165']]);
    expect(within(screen.getByTestId('capacity-personal')).getAllByRole('columnheader')[1]).toHaveTextContent('Days a year that miss, for the robotaxis, with the plan for cold days');
    expect(screen.getByTestId('capacity-personal')).toHaveTextContent('The depot has 131 places, and 124 of the robotaxis already stand in another lot on an average night.');
  });

  it('gives the months of the fleet for a contract before those of the most, when the table has both', async () => {
    cleanup();
    const year = { ...week.year, sizes: [...week.year.sizes, { ...week.year.sizes[1], fleet: 260, days_pct: 96.4, within: 98.2 }] };
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, year, all_year: allYear.all_year } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-months').textContent).toMatch(/^260 cars: the percent of the days of each month that meet the standard\. January is the weakest month\. Over the whole year, 98\.2% of the charges start within 30 minutes\.Jan 52%.*410 cars: .*Jan 10%/);
  });

  it('counts each freezing day of the full twin once in its first line, also when the list of hard days holds it', async () => {
    cleanup();
    const played = week.days.reduce((a, d) => a + d.levels.length, 0), { as_it_is } = allYear.all_year.twin;
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, all_year: allYear.all_year } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-read')).toHaveTextContent(`${played + 2} simulated days of 24 hours`);
    cleanup();
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, all_year: allYear.all_year, other_air: [{ run: as_it_is.run, day: 'Saturday', fleet: as_it_is.fleet, air_c: as_it_is.air_c, holds: false, pass: false, arm: '' }] } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-hard')).toBeTruthy();
    expect(screen.getByTestId('capacity-read')).toHaveTextContent(`${played + 2} simulated days of 24 hours`);
  });

  it('says that the plan is agreed once the table says so, and keeps the page without cases, personal cars or a freezing day', async () => {
    cleanup();
    const { sure: _s, personal: _p, twin: _t, ...rest } = allYear.all_year;
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, all_year: { ...rest, plan: { ...rest.plan, agreed: true } } } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-contract')).not.toHaveTextContent('proposal');
    expect(screen.getByTestId('capacity-cold-plan')).toHaveTextContent('The plan for cold days is agreed. It starts');
    for (const id of ['capacity-all-year-sure', 'capacity-freezing', 'capacity-personal']) expect(screen.queryByTestId(id)).toBeNull();
  });

  it('does not let a few days of the full twin stand alone, when the fast model ran the same fleet for many weeks', async () => {
    cleanup();
    const day = (n: number) => ({ friday: n + 20, saturday: n }), rows = [{ way: 'planner', days_pass: day(312) }, { way: 'simple', days_pass: day(170) }, { way: 'never early', days_pass: day(91) }];
    const arm = 'no planner: each car comes home at its lowest battery', more = structuredClone(week);
    more.days[0].levels.push({ ...structuredClone(week.days[0].levels[1]), run: '000000b9-0000', fleet: 385, arm }, { ...structuredClone(week.days[0].levels[0]), run: '000000b8-0000', fleet: 385, arm });
    const planning = { ...week.planning, steps: [{ ...week.planning.steps[0], way: 'never early' }, week.planning.steps[1]], by_day: { fleet: 410, weeks: 336, rows, other_fleets: [{ fleet: 385, weeks: 336, rows }] } };
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...more, planning } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-others')).toHaveTextContent('No planner: each car comes home at its lowest battery385 cars: 2 days meet it');
    expect(screen.getByTestId('capacity-lone-days')).toHaveTextContent('A few days say little. The fast model ran 336 weeks with 385 cars and no planner. Only 91 of the 336 Saturdays meet the standard. So without the planner, the most is 110 cars.');
  });

  it('says that the sizes of the fast model leave the service bays out, where a table goes past their limit', async () => {
    expect(screen.queryByTestId('capacity-bays-too')).toBeNull();
    cleanup();
    const at = (n: number) => ({ 'mild week': { largest: n, visits: 1.1 } }), rows = [{ latest: 15, earliest: 20, rule: true, seasons: at(410) }, { latest: 15, earliest: 30, seasons: at(435) },
      { latest: 20, earliest: 20, seasons: at(285), just_misses: { kind: 'mild week', day: 'saturday', least: 310, most: 385, from_100: 91, to_100: 94 } }];
    const draw = async (largest: number) => {
      researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, returns: { rows }, bays: { ...fixture.bays, saturday: { largest } } } } }] });
      const { unmount } = render(<TwinCapacityTab />);
      await screen.findByText(/from the research feed/);
      const texts = screen.queryAllByTestId('capacity-bays-too').map((p) => p.textContent), near = screen.getByTestId('capacity-near').textContent; unmount(); return { texts, near };
    };
    const says = 'These sizes count the chargers and the wash bays only. On a Saturday, the 2 service bays reach their limit at about 420 cars. A larger fleet needs one more service bay.';
    expect(await draw(420)).toEqual({ texts: [says], near: 'At exactly 20%, fleets of 310 to 385 cars miss the standard by only a little in a mild week. They meet it on 91 to 94 of 100 Saturdays.' });      // the ways to call a car end at 410
    expect((await draw(400)).texts).toHaveLength(2);
    expect((await draw(435)).texts).toEqual([]);
  });

  it('gives the most with other kinds of car, one fleet or a span', async () => {
    expect(screen.queryByTestId('capacity-kinds-of-car')).toBeNull();
    cleanup();
    const kinds_of_car = { kind: 'mild week', rows: [{ what: 'each car is one model that charges slowly', largest: 185 }, { what: 'each car is one other model', least: 310, largest: 535 }] };
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, kinds_of_car } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-kinds-of-car')).toHaveTextContent('The kinds of car change the number too. This is the most in a mild week with other cars:Each car is one model that charges slowly: 185 carsEach car is one other model: 310 to 535 cars');
  });

  it('says where the service bays reach the limit on a Saturday, when the table has it', async () => {
    cleanup();
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...fixture, bays: { ...fixture.bays, saturday: { largest: 405 } } } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-bays')).toHaveTextContent('On an average day, the bays meet the standard up to about 450 cars. On a Saturday, the limit is about 405 cars. With more cars, more than 5 of 100 jobs wait more than 30 minutes.');
  });

  it('says "all of these cases" when the size to promise meets the standard in each of them', async () => {
    cleanup();
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, promise: { fleet: 285, cases: 32, of: 32 } } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-promise')).toHaveTextContent('285 cars is the size to promise in mild weather. It meets the standard in all of these cases.');
  });

  it('says which longest wait the chart draws, and gives the longest of all days', () => {
    expect(screen.getByTestId('capacity-wait')).toHaveTextContent('Longest of an average day');
    expect(screen.getByTestId('capacity-longest')).toHaveTextContent('With 410 cars, the longest wait of an average day is 13 min. The longest wait in all 336 days is 55 min.');
  });

  it('gives the share of each day of the week that holds, for the sizes around the limit', () => {
    const t = screen.getByTestId('capacity-days');
    expect(t).toHaveTextContent('Each day of the week, mild week');
    expect(t).toHaveTextContent('The numbers are rounded down, so 100% means each of them.');
    expect(within(t).getAllByRole('row').map((r) => r.textContent)).toEqual([
      'CarsMonTueWedThuFriSatSunResult', '385100%100%100%100%100%100%100%Meets it', '410100%100%100%100%100%97%100%Meets it', '435100%100%100%100%95%85%93%Does not', '460100%100%97%93%75%62%68%Does not']);
    // the shares under the limit are marked in weight as well as in colour
    expect(within(t).getAllByRole('row')[3].querySelectorAll('.font-semibold')).toHaveLength(2);
  });

  it('gives each day of one run its own button and its own row', () => {
    const buttons = within(screen.getByRole('group', { name: 'Fleet size' })).getAllByRole('button');
    expect(buttons.map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['410 Friday', 'false'], ['410 Saturday', 'true'], ['410 Saturday, other week', 'false']]);
    expect(screen.getByText('What 410 cars do on a Saturday')).toBeTruthy();
    expect(screen.getByTestId('capacity-in-city')).toHaveTextContent('4 cars first waited in the city, parked, for a charger to open. The longest of these waits was 21 min.');
    fireEvent.click(buttons[0]);
    expect(screen.getByText('What 410 cars do on a Friday')).toBeTruthy();
    expect(screen.queryByTestId('capacity-in-city')).toBeNull();
    expect(screen.getAllByTestId('capacity-row').map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual(['mild week, Friday', 'mild week, Saturday', 'mild week, Saturday']);
  });

  it('keeps a visit for a charge apart from a visit for other work', () => {
    const w = screen.getByTestId('capacity-why');
    expect(w).toHaveTextContent('OTTO-Q called 350 cars only to charge. Half of them had 16.4% battery or less, and none had more than 25%. 21 of 100 had more than 20%.');
    expect(within(w).getAllByRole('table').map((t) => within(t).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent)))).toEqual([
      [['A rush comes, and the battery is low', '300', '17%'], ['The battery is low', '50', '10%']],
      [['A sensor is dirty', '12', '54%'], ['A fault', '7', '55%']]]);
  });

  it('gives the months of the year for that fleet, and the range when every input is off', () => {
    const m = screen.getByTestId('capacity-months');
    expect(screen.getByTestId('capacity-year')).toHaveTextContent('The fast model ran the 1,095 days of 3 Nashville years.');
    expect(m).toHaveTextContent('410 cars: the percent of the days of each month that meet the standard. January is the weakest month. Over the whole year, 91.6% of the charges start within 30 minutes.');
    expect(screen.getByTestId('capacity-year')).toHaveTextContent('210 cars is the largest fleet in this test that meets the standard on at least 95 of 100 days (97.1%). 410 cars meet it on 80.4% of the days.');
    expect(m).toHaveTextContent('Jan 10%Feb 31%Mar 84%');
    expect(m).toHaveTextContent('Dec 40%These numbers are rounded down, so 100% means each day of the month.');
    expect(m).toHaveTextContent('Apr 99%');      // 99.6
    const r = screen.getByTestId('capacity-range');
    expect(r).toHaveTextContent('Nobody measured these 3 inputs for this depot yet. So the fast model ran 32 cases in a mild week. In each case, all of them are different at the same time. The kinds of car and the rules stay the same. The 2 service bays are not in this test.');
    expect(r).toHaveTextContent('In 8 of 10 cases the most is between 310 and 435 cars. The middle is 360 cars.');
    expect(within(screen.getByTestId('capacity-held')).getAllByRole('listitem').map((x) => x.textContent)).toEqual([
      '285 cars32 of 32', '310 cars, the size to promise29 of 32', '335 cars24 of 32', '360 cars, the size to plan with19 of 32', '385 cars13 of 32', '410 cars, the most7 of 32', '435 cars4 of 32', '460 cars2 of 32', '485 cars1 of 32', '510 cars0 of 32']);
    const list = (id: string) => within(screen.getByTestId(id)).getAllByRole('listitem').map((x) => x.textContent);
    expect(screen.getByTestId('capacity-margin')).toHaveTextContent('One small error is enough to lower the most to 385 cars. Each of these does it:');
    expect(list('capacity-margin')).toEqual(['Every charge takes 3% longer', 'Each battery holds 4% less than a new one']);
    expect(list('capacity-inputs')).toEqual(['Minutes of a charge', 'Miles a car a day, midweek', 'Broken chargers at a time']);
  });

  it('speaks of one small error as one', async () => {
    cleanup();
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, margin: { ...week.margin, also_if: ['each battery holds 4% less than a new one'] } } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-margin')).toHaveTextContent('One small error is enough to lower the most to 385 cars. This one does it:Each battery holds 4% less than a new one');
  });

  it('draws a season with no day in the full twin from the fast model alone', () => {
    fireEvent.click(kind('January week'));
    expect(screen.getByText('Wait for a charger, January week')).toBeTruthy();
    expect(within(screen.getByTestId('capacity-days')).getAllByRole('row')).toHaveLength(3);
    expect(screen.queryByTestId('capacity-hours')).toBeNull();
    expect(screen.queryByTestId('capacity-why')).toBeNull();
  });
});

describe('a table whose sizes at the edge have more weeks than the others', () => {
  it('gives shares and the least number of days, so that no size looks better for its extra weeks', async () => {
    const more = structuredClone(week), edge = more.days[0].chance.find((c) => c.fleet === 410)!;
    edge.days = 1008; edge.days_pass = 1003;
    for (const w of Object.values(edge.week)) { w.days = 144; w.days_pass = 144; }
    edge.week.saturday.days_pass = 139;
    more.planning.steps[1].days = 672;
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: more } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    const t = screen.getByTestId('capacity-days');
    expect(t).toHaveTextContent('The fast model ran at least 48 weeks for each fleet size, and 144 weeks for the sizes at the limit.');
    expect(within(t).getAllByRole('row')[2].textContent).toBe('410100%100%100%100%100%96%100%Meets it');      // 139 of 144 is 96.5
    expect(screen.getByTestId('capacity-wait')).toHaveTextContent('The average of at least 336 days for each size, from the fast model.');
    expect(screen.getByTestId('capacity-planning')).toHaveTextContent('The fast model ran at least 168 days for each size near the limit.');
    expect(kind('mild week')).toHaveTextContent('The standard holds on 1,003 of 1,008 days.');
  });

  it('puts all the weeks of a size at the limit in the table, so that it says the same as the sentence at the top', async () => {
    const by = { monday: 672, tuesday: 672, wednesday: 672, thursday: 672, friday: 666, saturday: 643, sunday: 669 };
    const all_weeks = { weeks: 672, day: 'saturday', rows: [{ fleet: 410, held_pct: 95.7, by_day: by }, { fleet: 435, held_pct: 86 }] };
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, all_weeks } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-week')).toHaveTextContent('410 cars is the limit: about 1 Saturday in 23 does not meet the standard. With 435 cars it is 1 in 7, and that is too many.');
    const t = screen.getByTestId('capacity-days');
    expect(t).toHaveTextContent('The fast model ran at least 48 weeks for each fleet size, and 672 weeks for the sizes at the limit.');
    expect(within(t).getAllByRole('row').slice(1, 4).map((r) => r.textContent)).toEqual([
      '385100%100%100%100%100%100%100%Meets it', '410100%100%100%100%99%95%99%Meets it', '435100%100%100%100%95%85%93%Does not']);
    expect(t).not.toHaveTextContent('too near');
    fireEvent.click(kind('July week'));       // the many weeks are weeks of the mild season only
    expect(screen.getByTestId('capacity-days')).not.toHaveTextContent('672');
  });

  it('says that a size right on the mark is too near to count, and not that it is too many', async () => {
    const by = (friday: number, saturday: number) => ({ monday: 672, tuesday: 672, wednesday: 672, thursday: 672, friday, saturday, sunday: 672 });
    const all_weeks = { weeks: 672, day: 'saturday', rows: [{ fleet: 410, held: 660, held_pct: 98.2, by_day: by(672, 660) }, { fleet: 435, held: 641, held_pct: 95.4, by_day: by(670, 641) }] };
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, all_weeks } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-week')).toHaveTextContent('410 cars is the limit: about 1 Saturday in 56 does not meet the standard. With 435 cars it is 1 in 22. That is too near the mark of 1 in 20.');
    expect(screen.getByTestId('capacity-week')).not.toHaveTextContent('too many');
    const t = screen.getByTestId('capacity-days');
    expect(within(t).getAllByRole('row')[3].textContent).toBe('435100%100%100%100%99%95%100%Does not');
    expect(t).toHaveTextContent('With 435 cars, the weakest day is too near 95 in 100 to count.');
  });
});

describe('what a return percentage costs', () => {
  const at = (largest: number | null, visits: number | null = null) => ({ largest, visits });
  const returns = { rows: [
    { latest: 25, earliest: 30, also: '', seasons: { 'mild week': at(310, 1.2), 'January week': at(null) } },
    { latest: 15, earliest: 20, also: '', rule: true, seasons: { 'mild week': at(410, 1.05), 'January week': at(110) } },
    { latest: 15, earliest: 20, also: 'works on', seasons: { 'mild week': at(435, 1.04), 'January week': at(110) } }] };
  const one = { rows: [...returns.rows, { latest: 20, earliest: 20, also: '', seasons: { 'mild week': at(235, 1.1), 'January week': at(85) } }] };

  it('gives the largest fleet for each battery window, with the rule of the table first, and says who decides', async () => {
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, returns } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    const p = screen.getByTestId('capacity-returns');
    expect(p).toHaveTextContent('The owner of a car decides at which battery it comes home for a charge. The rule on this page is 15 to 20%. At 15%, OTTO-Q calls the car at once. From 20% down, it can call the car early.');
    expect(within(p).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Battery at the call', 'Mild week', 'January week', 'Visits a car a day']);
    expect(within(p).getAllByTestId('capacity-return-row').map((r) => r.textContent)).toEqual([
      '15 to 20% (the rule on this page)410 cars110 cars1.05',
      '15 to 20%. At 15%, the car works until a charger is almost free435 cars110 cars1.04',
      '25 to 30%310 carsNo size tested1.20']);
    expect(within(p).getAllByTestId('capacity-return-row').map((r) => /font-semibold/.test(r.className))).toEqual([true, false, false]);
  });

  it('says what one exact number of an owner means, and only when the table has such a row', async () => {
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, returns: one } } }] });
    const { unmount } = render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    const p = screen.getByTestId('capacity-returns');
    expect(p).toHaveTextContent('An owner can also name one number. OTTO-Q then calls the car for a charge at that number, and never early. It still plans the sensor cleans.');
    expect(within(p).getAllByTestId('capacity-return-row')[2]).toHaveTextContent('Exactly 20%, never earlier for a charge235 cars85 cars1.10');
    unmount();
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, returns } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-returns')).not.toHaveTextContent('one number');
    expect(screen.queryByTestId('capacity-near')).toBeNull();
  });

  it('says that a wider window holds more cars, and how high the same width holds the same number, from the table alone', async () => {
    const row = (latest: number, earliest: number, n: number) => ({ latest, earliest, also: '', seasons: { 'mild week': at(n, 1.1), 'January week': at(85) } });
    const say = async (rows: object[]) => {
      researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, returns: { rows } } } }] });
      const { unmount } = render(<TwinCapacityTab />);
      await screen.findByText(/from the research feed/);
      const text = screen.getByTestId('capacity-returns').textContent!; unmount(); return text;
    };
    const wide = [row(15, 30, 460), ...returns.rows, row(15, 25, 435), row(20, 25, 410)];
    expect(await say(wide)).toContain('A wider window holds more cars. In a mild week, 15 to 25% holds 435 cars, and 15 to 30% holds 460 cars. In that week, a higher window of the same width holds the same number, up to 25%.');
    expect(await say([...wide.filter((r) => r !== wide[1]), row(25, 30, 410), row(30, 35, 410)])).toContain('holds the same number, up to 35%.');      // each window of that width holds it
    const none = await say(returns.rows);      // no wider window in the table
    expect(none).not.toContain('wider window'); expect(none).not.toContain('higher window');
  });

  it('is left out when the table has none', async () => {
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: week } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.queryByTestId('capacity-returns')).toBeNull();
  });
});

describe('the hard days of the full twin', () => {
  const at = (x: object) => ({ run: '666e6c5a-3ec9', day: 'Saturday', fleet: 110, air_c: -8, arm: '', pass: false, holds: true, charge: { avg: 0, p95: 0, max: 4, within: 100, n: 268 }, drives_home: { n: 266, late_pct: 25.2, rain_mm: 0 }, ...x });
  const cool = at({ run: '229c00de-26b4', fleet: 410, air_c: 14, holds: false, charge: { avg: 20.8, p95: 105, max: 186.4, within: 79.6, n: 589 }, drives_home: { n: 570, late_pct: 27.4, rain_mm: 11.4 } });

  it('shows the day that meets the standard and the day that does not, by the written standard, and counts both days', async () => {
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, other_air: [cool, at({})] } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    const h = screen.getByTestId('capacity-hard');
    expect(h).toHaveTextContent('These days count for no fleet size.');
    expect(within(h).getAllByRole('listitem').map((l) => l.textContent)).toEqual([
      'Saturday, -8 °C, 110 carsMeets it100% of the 268 charges started within 30 minutes. The longest wait was 4 min. Run 666e6c5a.',
      'Saturday, 14 °C and 11 mm of rain, 410 carsDoes not79.6% of the 589 charges started within 30 minutes. The longest wait was 186 min. Run 229c00de.']);
    expect(screen.getByTestId('capacity-read')).toHaveTextContent(`${week.days.reduce((a, d) => a + d.levels.length, 0) + 2} simulated days`);
  });

  it('is left out when the table has none, and a day under other rules is not one of them', async () => {
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: { ...week, other_air: [at({ arm: 'no planner' }), { run: 'x' }] } } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.queryByTestId('capacity-hard')).toBeNull();
  });
});

describe('a table from before the fast model had its days in it', () => {
  it('reads as it did, with no word of a fast model, a week or a year', async () => {
    const { week: _w, year: _y, at_once: _a, outage: _o, planning: _p, when_broken: _b, ...old } = fixture;
    const table = { ...old, days: old.days.map(({ chance: _c, fails_because: _f, ...d }) => d) };
    researchFeed.mockResolvedValue({ ...FEED, findings: [{ ...FEED.findings[0], metrics: { capacity: table } }] });
    render(<TwinCapacityTab />);
    await screen.findByText(/from the research feed/);
    expect(screen.getByTestId('capacity-read')).toHaveTextContent('8 simulated days of 24 hours. Read Dec 29, 9:00 PM CT, from the research feed.');
    expect(kind('mild weekday')).toHaveTextContent('Mild weekday, 19.8 °C averageAt 510 cars the depot does not meet the standard. At 310 cars, fewer than 1 car a day waits more than 30 minutes.');
    expect(screen.getByTestId('capacity-tab')).not.toHaveTextContent('fast model');
    expect(screen.queryByTestId('capacity-week')).toBeNull();
    expect(screen.queryByTestId('capacity-year')).toBeNull();
    expect(screen.queryByTestId('capacity-at-once')).toBeNull();
    expect(screen.queryByTestId('capacity-outage')).toBeNull();
    expect(screen.queryByTestId('capacity-planning')).toBeNull();
  });
});

describe('without the feed', () => {
  // the tab with another file in the place of the app's own reading
  const withFile = async (file: unknown) => {
    vi.resetModules();
    vi.doMock('@/data/capacity.json', () => ({ default: file }));
    researchFeed.mockRejectedValue(new Error('network down'));
    const { TwinCapacityTab: Tab } = await import('./TwinCapacityTab');
    render(<Tab />);
  };
  afterEach(() => { vi.doUnmock('@/data/capacity.json'); vi.resetModules(); });

  it('can draw the file that the app carries, unless that file says it is empty', () => {
    expect(BUNDLED === null).toBe(bundled.read_at === null);
  });

  it('draws the reading bundled with the app, and says so', async () => {
    await withFile(fixture);
    expect(await screen.findByTestId('capacity-read')).toHaveTextContent('Read Dec 29, 9:00 PM CT, bundled with this app.');
    expect(screen.getAllByTestId('capacity-kind')).toHaveLength(2);
  });

  it('says there is no reading yet when neither the feed nor the app carries one, and shows no number', async () => {
    await withFile({ v: 4, read_at: null, days: [] });
    expect(await screen.findByTestId('capacity-empty')).toHaveTextContent('No capacity reading yet.');
    expect(screen.getByTestId('capacity-banner')).toHaveTextContent(BANNER);
    expect(screen.queryAllByTestId('capacity-row')).toHaveLength(0);
    expect(screen.queryAllByTestId('capacity-kind')).toHaveLength(0);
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
