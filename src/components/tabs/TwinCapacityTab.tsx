// ============================================================================
// TwinCapacityTab: how many cars the standard depot looks after in a day.
//
// Chase, 2026-12-28 and 2026-12-29: "how many vehicles MAX can we service any given day", with "20 to 30 minutes or 30
// minutes max for a charge or service to occur", and "figures we can share" on how many cars, how much uptime, and how
// many cars can come back at once. The lab measured it (otto-q-core lab/research/p4_max_throughput): the production
// engine on a private copy of the depot as built, one simulated day for each fleet size and kind of day.
//
// RESEARCH, NOT LIVE: the banner stands above everything, and this tab reads no run and no snapshot of the live depot.
// It reads the table from the research feed when the feed carries it (finding CAPACITY_SLUG), and otherwise the reading
// bundled with the app; it says which, and when the lab read it. With neither, it says there is no reading yet.
//
// Two instruments: the full twin (the production engine, minute by minute, one run a day) and the lab's fast model, which runs
// many days of a size with other chances each. A size counts only when both say so; the tab names the one each number is from.
//
// What it shows, top to bottom: the largest fleet for each kind of day; how much of a year each size holds; for the kind picked,
// the wait at each fleet size against the 30-minute line, and what the cars' hours went on; what other rules give; what each way of
// calling the cars home can hold; the service bays, from the lab's long calculation; many cars at once; a transformer that fails; every
// day with its run; what the days assume. One y-axis a chart.
// Words and numbers: src/lib/capacity.ts. This file only draws.
// ============================================================================
import { useMemo, useState, type ReactNode } from 'react';
import { ExternalLink, FlaskConical } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ScrollArea } from '@/components/ui/scroll-area';
import { GROUP } from '@/day/dayWords';
import { DAYS } from '@/day/days';
import { useResearchFeed } from '@/hooks/useResearchFeed';
import {
  HOUR_LABEL, availability, capacityFromFeed, carsText, chanceCurve, curvePoints, daysMet, headLevel, hourRows, longestWait, numText, otherRules, percentText, readCapacity, usualLevels, yearFleet,
  type Bays, type Capacity, type CapacityDay, type CapacityLevel, type HourKind, type Outage, type SurgePoint,
} from '@/lib/capacity';
import { ctTime, shortRunId } from '@/lib/research';
import bundled from '@/data/capacity.json';

/** The reading committed with the app: the lab's capacity.json. Null while that file holds no checked day. */
export const BUNDLED: Capacity | null = readCapacity(bundled);

// Chart inks for the cockpit's dark panel, in this fixed order: they pass the colour-blind and contrast checks as neighbours.
const INK = { axis: '#ffffff', grid: '#303030', base: '#6a6a6a', blue: '#338ced', orange: '#e76624', aqua: '#00a888' };
// what a car does, in the colours of the recorded-day page; this order keeps neighbours apart
const HOURS: readonly HourKind[] = ['out', 'home', 'waiting', 'charging', 'work', 'ready', 'towed'];
const HOUR_INK: Record<HourKind, string> = {
  out: GROUP.out.color, home: GROUP.home.color, waiting: GROUP.waiting.color, charging: GROUP.charging.color, work: GROUP.bay.color, ready: GROUP.ready.color, towed: '#474747',
};
const TICK = { fontSize: 10, fill: INK.axis };
const TIP = {
  contentStyle: { background: '#14161A', border: '1px solid #303030', borderRadius: 6, fontSize: 11, color: '#fff' },
  labelStyle: { color: '#fff', fontWeight: 600 }, itemStyle: { color: '#fff' },
} as const;
const PANEL = 'rounded-lg border border-white/[0.06] bg-canvas-panel p-3';
const TH = 'px-1.5 py-1 text-left font-display text-[9px] font-normal uppercase tracking-[0.06em] text-ink';
const TD = 'whitespace-nowrap px-1.5 py-1 font-mono text-[10.5px] tabular-nums text-ink';

function Banner() {
  return (
    <div role="note" data-testid="capacity-banner" className="flex items-start gap-2 rounded border border-dashed border-amber-300/50 bg-amber-300/[0.08] px-2.5 py-2">
      <FlaskConical size={14} aria-hidden className="mt-0.5 shrink-0 text-amber-300" />
      <p className="min-w-0 text-[11.5px] leading-5 text-ink">
        <span className="font-semibold text-amber-200">Research. Simulated. Not live.</span>{' '}
        The lab ran these days on a private copy of the engine, with more cars than the live depot has. Nothing here changes the depot.
      </p>
    </div>
  );
}

function Panel({ title, note, children, testId }: { title: string; note?: string; children: ReactNode; testId?: string }) {
  return (
    <section className={`space-y-1.5 ${PANEL}`} data-testid={testId}>
      <h4 className="text-[12.5px] font-semibold leading-snug text-ink">{title}</h4>
      {note && <p className="text-[10.5px] leading-4 text-ink">{note}</p>}
      {children}
    </section>
  );
}

const Verdict = ({ pass }: { pass: boolean }) => (
  <span data-testid="capacity-verdict" className={`rounded border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.06em] ${pass ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200' : 'border-brand-red/40 bg-brand-red/10 text-red-200'}`}>
    {pass ? 'Meets it' : 'Does not'}
  </span>
);

/** The largest fleet of one kind of day, in sentences: how often it holds, where it stops, and what a day of it looks like. */
function kindText(d: CapacityDay, standard: number): string {
  if (d.largest === null) return 'No fleet tested meets the standard.';
  const l = headLevel(d), met = daysMet(d, d.largest), next = d.chance.some((c) => c.fleet === d.first_that_fails && !c.pass) ? daysMet(d, d.first_that_fails) : '';
  return [
    met && `The standard holds on ${met}.`,
    d.first_that_fails === null ? 'No larger fleet is tested yet.' : next ? `At ${carsText(d.first_that_fails)} it holds on ${next}.` : `At ${carsText(d.first_that_fails)} the depot does not meet the standard.`,
    d.few !== null && `At ${carsText(d.few)}, fewer than 1 car a day waits more than ${standard} minutes.`,
    `${numText(l?.visits)} visits a day. Average wait for a charger ${numText(l?.charge?.avg, ' min')}. Longest wait for any job ${numText(l ? longestWait(l) : null, ' min')}.`,
  ].filter(Boolean).join(' ');
}

/** One row for each kind of day: the largest fleet, and the size at which it no longer holds. A row picks the day below. */
function Kinds({ cap, picked, onPick }: { cap: Capacity; picked: string; onPick: (k: string) => void }) {
  return (
    <div className="space-y-1" role="group" aria-label="Kind of day">
      {cap.days.map((d) => {
        const on = d.kind === picked;
        return (
          <button key={d.kind} type="button" aria-pressed={on} onClick={() => onPick(d.kind)} data-testid="capacity-kind" data-kind={d.kind}
            className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${on ? 'border-white/40 bg-white/10' : 'border-white/[0.08] bg-canvas-panel hover:border-white/25'}`}>
            <span className="min-w-0">
              <span className="block text-[12.5px] font-semibold text-ink">{d.kind.charAt(0).toUpperCase() + d.kind.slice(1)}{d.air_c === null ? '' : `, ${numText(d.air_c)} °C average`}</span>
              <span className="block text-[10.5px] leading-4 text-ink">{kindText(d, cap.standard_min)}</span>
            </span>
            <span className="whitespace-nowrap font-mono text-[20px] font-semibold tabular-nums text-ink">{carsText(d.largest)}</span>
          </button>
        );
      })}
    </div>
  );
}

function Legend({ items }: { items: { color: string; label: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-ink">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-0.5 w-3 rounded" style={{ background: i.color }} />{i.label}
        </span>
      ))}
    </div>
  );
}

const SERIES = [
  { key: 'avg', name: 'Average', color: INK.blue }, { key: 'p95', name: '95 of 100 wait less', color: INK.aqua }, { key: 'max', name: 'Longest', color: INK.orange },
] as const;

/** Round steps from 0 that hold the longest wait and the standard, five or six of them. */
function minuteTicks(top: number): number[] {
  const step = [10, 15, 30, 60, 120].find((x) => top / x <= 6) ?? Math.ceil(top / 360) * 60;
  return Array.from({ length: Math.ceil(top / step) + 1 }, (_, i) => i * step);
}

/** Waits against a number of cars, with the standard as a line. */
function Waits({ rows, x, standard, unit }: { rows: { max: number | null }[]; x: string; standard: number; unit: string }) {
  const ticks = minuteTicks(Math.max(standard + 5, ...rows.map((r) => r.max ?? 0)));
  return (
    <>
      <Legend items={SERIES.map((s) => ({ color: s.color, label: s.name }))} />
      <div className="h-[180px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
            <CartesianGrid stroke={INK.grid} vertical={false} />
            <XAxis dataKey={x} type="number" domain={['dataMin', 'dataMax']} tick={TICK} stroke={INK.base} tickLine={false} ticks={rows.map((r) => (r as unknown as Record<string, number>)[x])} padding={{ left: 14, right: 6 }} />
            <YAxis tick={TICK} stroke={INK.base} tickLine={false} domain={[0, ticks[ticks.length - 1]]} ticks={ticks} />
            <Tooltip {...TIP} cursor={{ stroke: INK.base }} labelFormatter={(f) => `${f} ${unit}`} formatter={(v: number, name) => [`${v} min`, name]} />
            <ReferenceLine y={standard} stroke="#fff" strokeDasharray="4 3" label={{ value: `${standard} min`, position: 'insideBottomLeft', fontSize: 10, fill: INK.axis }} />
            {SERIES.map((s) => (
              <Line key={s.key} type="linear" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={{ r: 4, fill: s.color, stroke: '#111317', strokeWidth: 2 }} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

/** One bar, 24 hours of the whole fleet, split by what the cars did. Every part is named with its share. */
function Hours({ level }: { level: CapacityLevel }) {
  const rows = hourRows(level).sort((a, b) => HOURS.indexOf(a.kind) - HOURS.indexOf(b.kind));
  if (!rows.length) return <p className="text-[11px] text-ink">The lab kept no hours for this day.</p>;
  return (
    <div data-testid="capacity-hours" className="space-y-2">
      <div className="flex h-4 w-full gap-[2px] overflow-hidden rounded" role="img" aria-label={rows.map((r) => `${HOUR_LABEL[r.kind]} ${percentText(r.pct)}`).join(', ')}>
        {rows.map((r) => <span key={r.kind} title={`${HOUR_LABEL[r.kind]}: ${percentText(r.pct)}`} style={{ flexGrow: r.pct, flexBasis: 0, background: HOUR_INK[r.kind] }} />)}
      </div>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10.5px] text-ink">
        {rows.map((r) => (
          <li key={r.kind} className="flex items-center gap-1.5">
            <span aria-hidden className="h-2 w-2 shrink-0 rounded-sm" style={{ background: HOUR_INK[r.kind] }} />
            <span className="min-w-0 flex-1">{HOUR_LABEL[r.kind]}</span>
            <span className="font-mono tabular-nums">{percentText(r.pct)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The percent of a year's days on which each fleet size meets the standard: one line. */
function Year({ year }: { year: NonNullable<Capacity['year']> }) {
  const first = Math.max(0, year.sizes.findIndex((s) => s.days_pct < 99.5) - 1), past = year.sizes.findIndex((s) => s.days_pct === 0);
  const rows = year.sizes.slice(first, past < 0 ? undefined : past + 1), most = yearFleet(year, 95), half = yearFleet(year, 50);
  return (
    <Panel title="One year, day by day" testId="capacity-year"
      note={`The fast model ran the ${numText(year.days)} days of a Nashville year. Each day has its own heat, cold and rain, and the riders of its day of the week.`}>
      <p className="text-[11px] leading-4 text-ink">
        {most && `${carsText(most.fleet)} meet the standard on ${numText(most.days_pct)}% of the days. `}
        {half && half.fleet !== most?.fleet && `${carsText(half.fleet)} meet it on ${numText(half.days_pct)}%.`}
      </p>
      <p className="text-[10.5px] leading-4 text-ink">Percent of the days on which each fleet size meets the standard.</p>
      <div className="h-[150px] w-full" role="img" aria-label={rows.map((r) => `${carsText(r.fleet)}: ${numText(r.days_pct)}%`).join(', ')}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: -14 }}>
            <CartesianGrid stroke={INK.grid} vertical={false} />
            <XAxis dataKey="fleet" type="number" domain={['dataMin', 'dataMax']} tick={TICK} stroke={INK.base} tickLine={false} ticks={rows.filter((r) => r.fleet % 50 === 0).map((r) => r.fleet)} padding={{ left: 14, right: 6 }} />
            <YAxis tick={TICK} stroke={INK.base} tickLine={false} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v: number) => `${v}%`} />
            <Tooltip {...TIP} cursor={{ stroke: INK.base }} labelFormatter={(f) => `${f} cars`} formatter={(v: number) => [`${numText(v)}%`, 'Days that meet the standard']} />
            <Line type="linear" dataKey="days_pct" stroke={INK.blue} strokeWidth={2} dot={{ r: 4, fill: INK.blue, stroke: '#111317', strokeWidth: 2 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}

function DayView({ day, standard }: { day: CapacityDay; standard: number }) {
  const points = useMemo(() => curvePoints(day), [day]), model = useMemo(() => chanceCurve(day), [day]);
  const levels = usualLevels(day), head = headLevel(day);
  const [picked, setPicked] = useState<string | null>(null);
  const level = levels.find((l) => l.run === picked) ?? head;
  const others = otherRules(day);
  return (
    <>
      <Panel title={`Wait for a charger, ${day.kind}`} testId="capacity-wait"
        note={`Minutes from the gate until the car goes to its charger, for each fleet size.${model.length ? ` The average of ${model[0].days} days for each size, from the fast model.` : ''}`}>
        <Waits rows={model.length ? model : points} x="fleet" standard={standard} unit="cars" />
      </Panel>
      {level && (
        <Panel title={`What ${carsText(level.fleet)} do in 24 hours`} note={`A car can take a rider ${percentText(availability(level))} of the day: it is out, or it stands ready at the depot.`}>
          {levels.length > 1 && (
            <div role="group" aria-label="Fleet size" className="flex flex-wrap gap-1">
              {levels.map((l) => (
                <button key={l.run} type="button" aria-pressed={l.run === level.run} onClick={() => setPicked(l.run)}
                  className={`rounded border px-2 py-0.5 font-mono text-[10.5px] tabular-nums text-ink ${l.run === level.run ? 'border-white/50 bg-white/10' : 'border-white/15 hover:border-white/35'}`}>
                  {l.fleet}{levels.filter((x) => x.fleet === l.fleet).indexOf(l) > 0 ? ', other day' : ''}
                </button>
              ))}
            </div>
          )}
          <Hours level={level} />
          {level.mwh_a_day !== null && level.peak_kw !== null && (
            <p className="text-[10.5px] leading-4 text-ink" data-testid="capacity-energy">
              The chargers give the cars {numText(level.mwh_a_day, ' MWh')} in the day. In their highest quarter hour they give {numText(level.peak_kw / 1000, ' MW')}.
            </p>
          )}
          <p className="text-[10.5px] leading-4 text-ink">
            Riders get {percentText(level.rider_hours_met)} of the car-hours they ask for. When riders ask for fewer cars, up to {carsText(level.rest_night)} rest away from the depot at night, and {carsText(level.rest_day)} in the day.
          </p>
          {day.bay && (
            <p className="text-[10.5px] leading-4 text-ink" data-testid="capacity-bay">
              The service bays had {numText(day.bay.n)} jobs for repairs, tires and due upkeep in all these days. {percentText(day.bay.within)} started within {standard} minutes. The longest wait was {numText(day.bay.max, ' min')}.
              {day.bay.planned ? ` OTTO-Q also did ${numText(day.bay.planned)} upkeep jobs early, in an empty bay.` : ''}
            </p>
          )}
        </Panel>
      )}
      {others.length > 0 && (
        <Panel title={`Other rules, ${day.kind}`} note="The same depot and the same riders. One rule changes." testId="capacity-others">
          <ul className="space-y-1 text-[11px] text-ink">
            {others.map((o) => (
              <li key={o.arm} className="flex justify-between gap-3">
                <span className="min-w-0">{o.arm.charAt(0).toUpperCase() + o.arm.slice(1)}</span>
                <span className="whitespace-nowrap font-mono tabular-nums">{o.largest === null ? `${carsText(o.failed)}: does not meet it` : `${carsText(o.largest)}: meets it`}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

/** The service bays at each fleet size, from the lab's long calculation: one line, and the standard's limit. */
function ServiceBays({ bays, count, limit, standard }: { bays: Bays; count: number | null; limit: number; standard: number }) {
  const rows = bays.sizes.filter((s) => s.jobs !== null), top = Math.ceil(Math.max(limit * 2, ...rows.map((r) => r.late)) / 5) * 5;
  return (
    <Panel title={`The ${count === null ? '' : `${count} `}service bays`} testId="capacity-bays"
      note={`One day has too few service-bay jobs to judge the bays. So the lab calculated ${numText(bays.days)} days of the bays alone.`}>
      {bays.largest !== null && (
        <p className="text-[11px] leading-4 text-ink">
          The bays meet the standard up to about {carsText(bays.largest)}. With more cars, more than {limit} of 100 jobs wait more than {standard} minutes.
        </p>
      )}
      <p className="text-[10.5px] leading-4 text-ink">Of 100 jobs, how many wait more than {standard} minutes, for each fleet size. Early upkeep is not in the count.</p>
      <div className="h-[150px] w-full" role="img" aria-label={rows.map((r) => `${carsText(r.fleet)}: ${numText(r.late)} of 100`).join(', ')}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
            <CartesianGrid stroke={INK.grid} vertical={false} />
            <XAxis dataKey="fleet" type="number" domain={['dataMin', 'dataMax']} tick={TICK} stroke={INK.base} tickLine={false} ticks={rows.map((r) => r.fleet)} padding={{ left: 14, right: 6 }} />
            <YAxis tick={TICK} stroke={INK.base} tickLine={false} domain={[0, top]} ticks={Array.from({ length: top / 5 + 1 }, (_, i) => i * 5)} />
            <Tooltip {...TIP} cursor={{ stroke: INK.base }} labelFormatter={(f) => `${f} cars`}
              formatter={(v: number, _n, p) => [`${numText(v)} of 100. ${numText((p.payload as Bays['sizes'][number]).jobs)} jobs a day, average wait ${numText((p.payload as Bays['sizes'][number]).avg, ' min')}`, 'Wait too long']} />
            <ReferenceLine y={limit} stroke="#fff" strokeDasharray="4 3" label={{ value: `${limit} of 100`, position: 'insideBottomLeft', fontSize: 10, fill: INK.axis }} />
            <Line type="linear" dataKey="late" stroke={INK.blue} strokeWidth={2} dot={{ r: 4, fill: INK.blue, stroke: '#111317', strokeWidth: 2 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}

/** For each fleet size, how many cars can come home in the same minute. */
function AtOnce({ once, standard, pass }: { once: NonNullable<Capacity['at_once']>; standard: number; pass: number }) {
  return (
    <Panel title="How many cars can come home at once" testId="capacity-at-once"
      note={`OTTO-Q calls the emptiest cars home in the same minute, at 5 PM Central on a mild weekday. The fast model ran ${once.days} days for each fleet size.`}>
      <p className="text-[10.5px] leading-4 text-ink">The most cars at once, with at least {pass} of 100 of them at a charger within {standard} minutes. A large fleet keeps the chargers busy, so it has less room.</p>
      <table className="w-full border-collapse">
        <thead><tr className="border-b border-white/[0.06]"><th className={TH}>Cars in the fleet</th><th className={`${TH} text-right`}>Cars at once</th></tr></thead>
        <tbody>
          {once.most.map((m) => (
            <tr key={m.fleet} className="border-b border-white/[0.04] last:border-0">
              <td className={TD}>{numText(m.fleet)}</td><td className={`${TD} text-right`}>{m.cars ? numText(m.cars) : `fewer than ${once.least}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

/** The same depot, cars and riders under each way of calling a car home: one bar a way, named above it. */
function Planning({ plan }: { plan: NonNullable<Capacity['planning']> }) {
  const top = Math.max(...plan.steps.map((s) => s.largest));
  return (
    <Panel title="What the planner adds" testId="capacity-planning"
      note={`The largest fleet that meets the standard on a ${plan.kind}. Only the way to call the cars home changes. The fast model ran ${plan.days} days for each size near the limit.`}>
      <p className="text-[10.5px] leading-4 text-ink">From the third line, each line adds one rule to the line above it.</p>
      <ol className="space-y-1.5">
        {plan.steps.map((s) => (
          <li key={s.what} className="space-y-1 text-[11px] leading-4 text-ink">
            <span className="flex items-end justify-between gap-3">
              <span className="min-w-0">{s.what}</span><span className="whitespace-nowrap font-mono tabular-nums">{carsText(s.largest)}</span>
            </span>
            <span aria-hidden className="block h-2 rounded-r" style={{ width: `${(100 * s.largest) / top}%`, background: INK.blue }} />
          </li>
        ))}
      </ol>
    </Panel>
  );
}

/** Failures of an evening in the fast model: the largest fleet that still meets the standard. */
const brokenText = (b: Capacity['broken'][number]): string =>
  b.holds === null ? `With ${b.what}, no fleet of ${carsText(b.least)} or more meets the standard.` : `With ${b.what}, a fleet of up to ${carsText(b.holds)} still meets the standard.`;

/** A day that lost a transformer, against the same day without the failure. */
function Failure({ o, count, standard, broken }: { o: Outage; count: number | null; standard: number; broken: Capacity['broken'] }) {
  const clock = (t: string) => new Date(t).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' });
  return (
    <Panel title="A transformer fails" testId="capacity-outage"
      note={`${o.posts_stopped}${count === null ? '' : ` of ${count}`} chargers stop from ${clock(o.from)} to ${clock(o.to)} Central, with ${carsText(o.fleet)} in the fleet. This is one day of the full twin.`}>
      <p className="text-[11px] leading-4 text-ink">
        {percentText(o.with.within)} of the charges of the day still start within {standard} minutes. Without the failure it is {percentText(o.without.within)}. The longest wait is {numText(o.with.max, ' min')}, not {numText(o.without.max, ' min')}. Riders get {percentText(o.with.rider_hours_met)} of the car-hours they ask for.
      </p>
      {broken.length > 0 && (
        <p className="text-[11px] leading-4 text-ink" data-testid="capacity-broken">
          The fast model ran {broken[0].days} such days for each fleet size. {broken.map(brokenText).join(' ')}
        </p>
      )}
    </Panel>
  );
}

function Surge({ rows, standard }: { rows: SurgePoint[]; standard: number }) {
  if (!rows.length) return null;
  return (
    <Panel title="Many cars at once" testId="capacity-surge"
      note={`OTTO-Q calls this many cars home in the same minute, at 5 PM Central, with ${carsText(rows[0].fleet)} in the fleet. Minutes that they wait for a charger.`}>
      {rows.length > 2 ? <Waits rows={rows} x="cars" standard={standard} unit="cars at once" /> : rows.map((r) => (
        <p key={r.cars} className="text-[11px] leading-4 text-ink">
          {carsText(r.cars)}: the average wait is {numText(r.avg, ' min')} and the longest is {numText(r.max, ' min')}. {percentText(r.within)} of them start within {standard} minutes.
        </p>
      ))}
    </Panel>
  );
}

function Table({ cap }: { cap: Capacity }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-white/[0.06] bg-canvas-panel">
      <table data-testid="capacity-table" className="w-full border-collapse">
        <thead><tr className="border-b border-white/[0.06]">
          {['Day', 'Cars', 'Standard', 'Rules', 'Charger wait: average, 95 of 100, longest', 'Every job within 30 min', 'Riders served', 'Can take a rider', 'Visits a car', 'Run'].map((h) => <th key={h} className={TH}>{h}</th>)}
        </tr></thead>
        <tbody>
          {cap.days.flatMap((d) => d.levels.map((l) => (
            <tr key={l.run} data-testid="capacity-row" data-run={l.run} className="border-b border-white/[0.04] last:border-0">
              <td className={TD}>{d.kind}</td><td className={TD}>{l.fleet}</td><td className={TD} title={l.fails_on.join(', ')}><Verdict pass={l.pass} /></td><td className={TD}>{l.arm || 'usual'}</td>
              <td className={TD}>{numText(l.charge?.avg)}, {numText(l.charge?.p95)}, {numText(l.charge?.max, ' min')}</td><td className={TD}>{percentText(l.every_job_within)}</td>
              <td className={TD}>{percentText(l.rider_hours_met)}</td><td className={TD}>{percentText(availability(l))}</td><td className={TD}>{numText(l.visits_a_car)}</td><td className={TD} title={l.run}>{shortRunId(l.run)}</td>
            </tr>
          )))}
        </tbody>
      </table>
    </div>
  );
}

function View({ cap }: { cap: Capacity }) {
  const [kind, setKind] = useState(cap.days[0].kind);
  const day = cap.days.find((d) => d.kind === kind) ?? cap.days[0], s = cap.site, model = cap.days.some((d) => d.chance.length);
  return (
    <div className="space-y-3" data-testid="capacity-view">
      <div className="space-y-1 px-0.5">
        <h3 className="text-[13px] font-semibold text-ink">The largest fleet that one depot looks after</h3>
        {cap.week !== null && (
          <p className="text-[12.5px] leading-5 text-ink" data-testid="capacity-week">
            <span className="font-semibold">{carsText(cap.week)}</span> on every day of a mild week. Riders ask for the most cars on Friday and Saturday.
          </p>
        )}
        <p className="text-[11px] leading-4 text-ink">
          {s ? `The depot as built: ${s.posts} fast chargers, ${s.wash_bays} wash bays and ${s.service_bays} service bays. ` : ''}
          The standard: at least {cap.pass_pct} of 100 jobs start within {cap.standard_min} minutes{model ? `, on at least ${cap.pass_pct} of 100 days` : ''}. Each number is the largest fleet tested that meets it.
        </p>
      </div>
      <Kinds cap={cap} picked={day.kind} onPick={setKind} />
      {DAYS.length > 0 && (
        <a href="/day.html" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded border border-white/20 px-2.5 py-1.5 text-[11.5px] font-medium text-ink hover:border-white/45">
          See a recorded day in the yard <ExternalLink size={12} aria-hidden />
        </a>
      )}
      {cap.year && <Year year={cap.year} />}
      <DayView key={day.kind} day={day} standard={cap.standard_min} />
      {cap.planning && <Planning plan={cap.planning} />}
      {cap.bays && <ServiceBays bays={cap.bays} count={s?.service_bays ?? null} limit={100 - cap.pass_pct} standard={cap.standard_min} />}
      {cap.at_once && <AtOnce once={cap.at_once} standard={cap.standard_min} pass={cap.pass_pct} />}
      <Surge rows={cap.surge} standard={cap.standard_min} />
      {cap.outage.map((o, i) => <Failure key={o.run} o={o} count={s?.posts ?? null} standard={cap.standard_min} broken={i ? [] : cap.broken} />)}
      <Table cap={cap} />
      {cap.assumes.length > 0 && (
        <Panel title="What these days assume" testId="capacity-assumes">
          <ul className="list-disc space-y-0.5 pl-4 text-[11px] leading-4 text-ink">{cap.assumes.map((a) => <li key={a}>{a}</li>)}</ul>
        </Panel>
      )}
    </div>
  );
}

export function TwinCapacityTab() {
  const { feed } = useResearchFeed();
  const fromFeed = useMemo(() => capacityFromFeed(feed), [feed]);
  const cap = fromFeed ?? BUNDLED;
  const n = cap?.days.reduce((a, d) => a + d.levels.length, 0) ?? 0, fast = cap?.days.reduce((a, d) => a + d.chance.reduce((b, c) => b + c.days, 0), cap.year?.days ?? 0) ?? 0;
  return (
    <div data-testid="capacity-tab" className="flex min-h-0 flex-1 flex-col">
      <div className="mx-auto w-full max-w-3xl space-y-2 px-2 pt-2">
        <Banner />
        {cap && (
          <p data-testid="capacity-read" className="px-0.5 pb-1 text-[11px] text-ink">
            {n} simulated {n === 1 ? 'day' : 'days'} of 24 hours{fast ? ` in the full twin, and ${numText(fast)} in the lab's fast model` : ''}. Read {ctTime(cap.read_at) ?? 'at an unknown time'}, {fromFeed ? 'from the research feed' : 'bundled with this app'}.
          </p>
        )}
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto w-full max-w-3xl p-2">
          {cap ? <View key={cap.read_at} cap={cap} /> : (
            <div data-testid="capacity-empty" className="p-4 text-center">
              <p className="text-xs text-ink">No capacity reading yet.</p>
              <p className="mt-1 text-[10px] text-ink">The research lab puts its table here.</p>
            </div>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
