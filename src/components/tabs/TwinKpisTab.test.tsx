import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import board from './__fixtures__/kpiBoard.fd6ed035.json';

// The tab reads the run's five KPIs from the edge function and the KPI board from the engine. Keep both off the
// network in a unit test: the five stay pending, and the board answers with the capture of run fd6ed035.
const kpiBoard = vi.fn(() => new Promise(() => {}));
vi.mock('@/lib/ottoTwin', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ottoTwin')>();
  return { ...actual, twin: { ...actual.twin, kpis: vi.fn(() => new Promise(() => {})), kpiBoard: (...a: unknown[]) => kpiBoard(...(a as [])) } };
});
import { cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { useTwinStore } from '@/store/twinStore';
import type { TwinSnapshot } from '@/lib/ottoTwin';
import { TwinKpisTab } from './TwinKpisTab';

afterEach(() => { cleanup(); useTwinStore.getState().reset(); kpiBoard.mockReset(); kpiBoard.mockImplementation(() => new Promise(() => {})); });

describe('live KPI evidence', () => {
  it('does not report absent grid, solar, or price data as measured zero', () => {
    useTwinStore.setState({
      activeSimRunId: 'run-1',
      snapshot: {
        run: { sim_run_id: 'run-1', tick_count: 0 },
        fleet: { counts: { deployed: 5 }, total: 5, vehicles: [] },
        energy: {}, grid: {}, bess: {}, counters: {},
      } as unknown as TwinSnapshot,
    });
    render(<TwinKpisTab />);
    for (const label of ['Grid Import', 'Solar Output', 'LMP']) {
      expect(screen.getByText(label).parentElement?.textContent).toContain('—');
    }
  });
});

describe('the KPI board', () => {
  it('leads with fleet uptime, then turnaround, charge at departure, on time and cars out', async () => {
    kpiBoard.mockImplementation(() => Promise.resolve(board.board));
    useTwinStore.setState({ activeSimRunId: 'fd6ed035-9341-417e-8266-11055f6a86e6', snapshot: null });
    render(<TwinKpisTab />);
    const hero = await screen.findByTestId('kpi-uptime');
    expect(hero.textContent).toContain('24%');
    expect(hero.textContent).toContain('of fleet time on the road or ready to go');
    expect(screen.getByTestId('kpi-tile-turnaround').textContent).toContain('1 h 57 min');
    expect(screen.getByTestId('kpi-tile-charged').textContent).toContain('118 of 118');
    expect(screen.getByTestId('kpi-tile-on_time').textContent).toContain('75%');
    expect(screen.getByTestId('kpi-tile-out').textContent).toContain('118');
    // where fleet time went: a legend for every part, and the wait in one sentence
    const split = screen.getByTestId('kpi-split');
    expect(within(split).getByRole('list', { name: 'Legend' }).querySelectorAll('li')).toHaveLength(7);
    expect(split.textContent).toMatch(/Cars waited 40% of fleet time: 32% after arrival, 8% between steps\./);
    // energy reads the run's own integrals, and the caption names the run and its window
    const energy = screen.getByTestId('kpi-energy').textContent ?? '';
    expect(energy).toContain('4,364 kWh');
    // the month's demand charge on the depot's own tariff, with the one limit on it said under the card
    expect(energy).toContain('$12,989');
    expect(energy).toContain('The bill uses the highest 30 minutes in the month.');
    expect(screen.getByText(/Run fd6ed035 · busy_day · sim 8:00 AM – 1:50 PM CT · 116 cars/)).toBeTruthy();
    // the five stay on the tab, closed, under the board
    expect(screen.getByText('Engineering KPIs · the five')).toBeTruthy();
  });

  it('says why when a run has no state history, instead of drawing zeros', async () => {
    kpiBoard.mockImplementation(() => Promise.resolve({ ok: false, error: 'no_state_history' }));
    useTwinStore.setState({ activeSimRunId: 'old-run', snapshot: null });
    render(<TwinKpisTab />);
    expect(await screen.findByText(/has no car state history left/)).toBeTruthy();
    expect(screen.queryByTestId('kpi-uptime')).toBeNull();
  });
});

// ── site power, and the price under it ──────────────────────────────────────
// Export and LMP were never on screen: both were <Line>s in an <AreaChart>, and recharts draws only the marks its chart
// type registers (an AreaChart registers <Area> alone). So these tests look for the drawn mark.
describe('the site power chart and the price chart', () => {
  type Frame = [solar: number, charging: number, gridImport: number, gridExport: number, lmp: number | null];
  /** Sample ticks: solar rises past the load, so the depot starts to export, and the price steps down with it. */
  const FRAMES: Frame[] = [
    [40, 1200, 1260, 0, 44], [180, 900, 820, 0, 44], [320, 400, 180, 0, 44], [420, 60, 0, 260, 38], [480, 0, 0, 380, 38],
  ];

  // jsdom has no layout, and recharts draws nothing without a size: give each chart one, and each label its own.
  let layout: MockInstance[];
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    layout = [
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const isChart = this.matches('.recharts-responsive-container, .recharts-wrapper');
        return { left: 0, top: 0, width: isChart ? 372 : 20, height: isChart ? 150 : 10 } as DOMRect;
      }),
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(372),
    ];
  });
  afterEach(() => { layout.forEach((l) => l.mockRestore()); vi.unstubAllGlobals(); });

  /** Send the ticks through the store, as the live feed does, and draw the tab. */
  function show(frames: Frame[]) {
    const { setActiveSimRunId, setSnapshot } = useTwinStore.getState();
    setActiveSimRunId('run-1');
    frames.forEach(([solar_kw, ev_charging_kw, grid_import_kw, grid_export_kw, lmp], i) => setSnapshot({
      run: { sim_run_id: 'run-1', tick_count: 10 + i }, fleet: { counts: {}, total: 0, vehicles: [] },
      energy: { solar_kw, ev_charging_kw, grid_import_kw, grid_export_kw, building_kw: 100 },
      grid: lmp === null ? {} : { lmp_usd_mwh: lmp }, bess: {}, counters: {},
    } as unknown as TwinSnapshot));
    render(<TwinKpisTab />);
    return { power: screen.getByTestId('kpi-power-chart'), price: screen.getByTestId('kpi-lmp-chart') };
  }

  const asCss = (color: string) => { const el = document.createElement('i'); el.style.background = color; return el.style.background; };
  /** What a viewer does: read a name, take the colour of the key beside it, and find the line in that colour. */
  function drawn(chart: HTMLElement, name: string) {
    const key = within(chart).getByText(name).previousElementSibling as HTMLElement;
    const lines = [...chart.querySelectorAll('path.recharts-curve')].filter((p) => asCss(p.getAttribute('stroke') ?? '') === key.style.background);
    expect(lines, `lines drawn in the colour of "${name}"`).toHaveLength(1);
    return lines[0].getAttribute('d') ?? '';
  }
  /** The points a curve goes through: where it starts, and the end of each segment. */
  const points = (d: string) => (d.match(/[MLC][^MLC]*/g) ?? []).map((s) => {
    const n = s.slice(1).split(',').map(Number);
    return { x: n[n.length - 2], y: n[n.length - 1] };
  });

  it('draws all four series: Solar, Charging and Export in kW, and LMP in its own chart', () => {
    const { power, price } = show(FRAMES);
    const [solar, charging, exported] = ['Solar', 'Charging', 'Export'].map((name) => points(drawn(power, name)));
    const lmp = points(drawn(price, 'LMP'));
    for (const line of [solar, charging, exported, lmp]) {
      expect(line).toHaveLength(FRAMES.length);
      expect(line.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    }
    // y grows downward: solar climbs, charging falls, and Export leaves the zero line when the depot starts to export
    expect(solar[4].y).toBeLessThan(solar[0].y);
    expect(charging[4].y).toBeGreaterThan(charging[0].y);
    expect(exported[2].y).toBe(exported[0].y);
    expect(exported[4].y).toBeLessThan(exported[3].y);
    expect(exported[3].y).toBeLessThan(exported[2].y);
  });

  it('keeps the price off the kW scale, on the same time axis', () => {
    const { power, price } = show(FRAMES);
    // three lines on the kW scale, and no name for a fourth
    expect(power.querySelectorAll('path.recharts-curve:not([stroke="none"])')).toHaveLength(3);
    expect(within(power).queryByText('LMP')).toBeNull();
    const lmp = points(drawn(price, 'LMP'));
    // $44 to $38 is a step a viewer can see. On the 1,200 kW axis it would be under 1 px.
    expect(lmp[3].y - lmp[2].y).toBeGreaterThan(8);
    // each tick is at the same x in both charts
    expect(lmp.map((p) => p.x)).toEqual(points(drawn(power, 'Export')).map((p) => p.x));
  });

  it('writes the titles, the names and the axes in white', () => {
    const { power, price } = show(FRAMES);
    const words = [...['Site power', 'Solar', 'Charging', 'Export'].map((w) => within(power).getByText(w)), within(price).getByText('LMP')];
    for (const word of words) {
      expect(word.closest('.text-ink, .text-ink-dim'), word.textContent ?? '').not.toBeNull();   // both are #FFFFFF in tailwind.config.ts
      expect(word.style.color).toBe('');
    }
    for (const chart of [power, price]) {
      const ticks = [...chart.querySelectorAll('.recharts-cartesian-axis-tick-value')];
      expect(ticks.length).toBeGreaterThan(2);
      expect(ticks.map((t) => t.getAttribute('fill'))).toEqual(ticks.map(() => '#FFFFFF'));
    }
  });

  it('reads both charts at one tick with one hover, in white and with units', () => {
    const { power, price } = show(FRAMES);
    const plot = power.querySelector('.recharts-wrapper') as HTMLElement;
    const move = createEvent.mouseMove(plot);
    Object.defineProperties(move, { pageX: { value: points(drawn(power, 'Export'))[3].x }, pageY: { value: 60 } });   // jsdom gives an event no page position
    fireEvent(plot, move);
    const tip = (chart: HTMLElement) => chart.querySelector('.recharts-default-tooltip') as HTMLElement;
    const lines = (chart: HTMLElement) => [...tip(chart).querySelectorAll('p, li')].map((e) => e.textContent);
    expect(lines(power)).toEqual(['t13', 'Solar : 420 kW', 'Charging : 60 kW', 'Export : 260 kW']);
    expect(lines(price)).toEqual(['t13', 'LMP : 38 $/MWh']);
    for (const box of [tip(power), tip(price)]) {
      for (const e of [box, ...box.querySelectorAll<HTMLElement>('li')]) expect(e.style.color).toBe('rgb(255, 255, 255)');
    }
  });

  it('leaves a gap where a tick carries no price, and does not draw it as $0', () => {
    const { price } = show(FRAMES.map((f, i) => (i === 2 ? [f[0], f[1], f[2], f[3], null] : f) as Frame));
    expect(useTwinStore.getState().energyHistory.map((p) => p.lmp)).toEqual([44, 44, null, 38, 38]);
    const d = drawn(price, 'LMP');
    expect(d.match(/M/g)).toHaveLength(2);   // two pieces: before the gap, and after it
    expect(points(d)).toHaveLength(4);
  });
});
