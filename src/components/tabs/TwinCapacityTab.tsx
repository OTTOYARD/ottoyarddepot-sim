// ============================================================================
// TwinCapacityTab: how many cars the standard depot looks after, on every day of a week.
//
// Chase, 2026-12-28 and 2026-12-29: "how many vehicles MAX can we service any given day", with "20 to 30 minutes or 30
// minutes max for a charge or service to occur", and "figures we can share" on how many cars, how much uptime, and how
// many cars can come back at once. The lab measured it (otto-q-core lab/research/p4_max_throughput): the production
// engine on a private copy of the depot as built. One fleet works all week, so a size counts when each day of the week holds.
//
// RESEARCH, NOT LIVE: the banner stands above everything, and this tab reads no run and no snapshot of the live depot.
// It reads the table from the research feed when the feed carries it (finding CAPACITY_SLUG), and otherwise the reading
// bundled with the app; it says which, and when the lab read it. With neither, it says there is no reading yet.
//
// Two instruments: the full twin (the production engine, minute by minute, one run a day) and the lab's fast model, which runs
// many days of a size with other chances each. A size counts only when both say so; the tab names the one each number is from.
//
// What it shows, top to bottom: one size for the whole year, which is what a contract names, with the days a year that miss (Chase, 2026-12-31); the largest fleet for each season; how much of a year each size holds; the range when every input
// is off; for the season picked, the wait at each fleet size against the 30-minute line, how often each day of the week holds, and
// what the cars' hours went on, and why they came home (a charge and other work apart); what other rules give; what each way of
// calling the cars home can hold; the service bays, from the lab's long calculation; many cars at once; a transformer that fails; every
// day with its run; what the days assume. One y-axis a chart.
// Words and numbers: src/lib/capacity.ts. This file only draws.
// ============================================================================
import { useMemo, useState, type ReactNode } from 'react';
import { FlaskConical } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ScrollArea } from '@/components/ui/scroll-area';
import { GROUP, WHY_HEAD, whyHome } from '@/day/dayWords';
import { RecordedDays } from '@/day/RecordedDays';
import { useResearchFeed } from '@/hooks/useResearchFeed';
import {
  HOUR_LABEL, availability, capacityFromFeed, carsText, chanceCurve, curvePoints, daysMet, fleetOf, headDays, headLevel, hourRows, levelKey, longestOfAll, numText, otherRules, percentText, readCapacity, strictYear, usualLevels, weakestDay,
  weekSizes, wholePercent, yearFleet,
  type AllYear, type Bays, type Capacity, type CapacityDay, type CapacityLevel, type HardDay, type HourKind, type Outage, type SurgePoint,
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

/** A line of the table as a sentence: with a capital. */
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The largest fleet of one kind of day, in sentences: how often it holds, where it stops, and what a day of it looks like. */
function kindText(d: CapacityDay, standard: number): string {
  const fleet = fleetOf(d), head = headDays(d), worst = longestOfAll(d), next = d.chance.find((c) => c.fleet === d.first_that_fails && !c.pass), weak = weakestDay(next);
  const met = daysMet(d, fleet), stops = !next ? '' : weak ? `At ${carsText(next.fleet)} it holds on ${weak.days_pass} of ${weak.days} ${weak.day}s.` : `At ${carsText(next.fleet)} it holds on ${daysMet(d, next.fleet)}.`;
  if (fleet === null) return [next?.week.length ? 'No fleet tested meets the standard on each day of the week.' : 'No fleet tested meets the standard.', stops].filter(Boolean).join(' ');
  return [
    met && `The standard holds on ${met}.`,
    d.largest === null && 'This is from the fast model alone.',
    d.first_that_fails === null ? 'No larger fleet is tested yet.' : stops || `At ${carsText(d.first_that_fails)} the depot does not meet the standard.`,
    d.few !== null && `At ${carsText(d.few)}, fewer than 1 car a day waits more than ${standard} minutes.`,
    head && `${numText(head.visits)} visits ${head.day ? `on a ${head.day}` : 'a day'}. Average wait for a charger ${numText(head.wait, ' min')}${head.days > 1 ? `, over ${head.days} ${head.day || 'day'}s of the full twin` : ''}.`,
    worst && `In the ${worst.days === 1 ? 'one day' : `${worst.days} days`} of the full twin with ${carsText(worst.fleet)}, the longest wait for any job was ${numText(worst.min, ' min')}.`,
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
            <span className="whitespace-nowrap font-mono text-[20px] font-semibold tabular-nums text-ink">{carsText(fleetOf(d))}</span>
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

/** Waits against a number of cars, with the standard as a line. `longest` names the line of the longest wait: of one day, or of an average day. */
function Waits({ rows, x, standard, unit, longest = 'Longest' }: { rows: { max: number | null }[]; x: string; standard: number; unit: string; longest?: string }) {
  const ticks = minuteTicks(Math.max(standard + 5, ...rows.map((r) => r.max ?? 0)));
  const series = SERIES.map((s) => (s.key === 'max' ? { ...s, name: longest } : s));
  return (
    <>
      <Legend items={series.map((s) => ({ color: s.color, label: s.name }))} />
      <div className="h-[180px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 40, bottom: 0, left: -18 }}>
            <CartesianGrid stroke={INK.grid} vertical={false} />
            <XAxis dataKey={x} type="number" domain={['dataMin', 'dataMax']} tick={TICK} stroke={INK.base} tickLine={false} ticks={rows.map((r) => (r as unknown as Record<string, number>)[x])} padding={{ left: 14, right: 6 }} />
            <YAxis tick={TICK} stroke={INK.base} tickLine={false} domain={[0, ticks[ticks.length - 1]]} ticks={ticks} />
            <Tooltip {...TIP} cursor={{ stroke: INK.base }} labelFormatter={(f) => `${f} ${unit}`} formatter={(v: number, name) => [`${v} min`, name]} />
            <ReferenceLine y={standard} stroke="#fff" strokeDasharray="4 3" label={{ value: `${standard} min`, position: 'right', fontSize: 10, fill: INK.axis }} />
            {series.map((s) => (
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

/** Why the cars came home that day: the charges and the other work in two lists, each reason with the average battery at the call. */
function WhyHome({ level }: { level: CapacityLevel }) {
  const why = whyHome(level.why), c = level.to_charge;
  if (!why.charge.length && !why.service.length) return null;
  return (
    <Panel title={`Why ${carsText(level.fleet)} come home${level.day ? ` on a ${level.day}` : ''}`} testId="capacity-why">
      {c && (
        <p className="text-[11px] leading-4 text-ink">
          OTTO-Q called {carsText(c.n)} only to charge. Half of them had {numText(c.median)}% battery or less, and none had more than {numText(Math.ceil(c.most))}%.{c.over_20 > 0 && ` ${numText(c.over_20)} of 100 had more than 20%.`}
        </p>
      )}
      {(['charge', 'service'] as const).map((main) => why[main].length > 0 && (
        <div key={main} className="space-y-0.5">
          <p className="text-[10.5px] font-semibold leading-4 text-ink">{WHY_HEAD[main]}</p>
          <table className="w-full border-collapse">
            <thead><tr className="border-b border-white/[0.06]"><th className={TH}>Main reason</th><th className={`${TH} text-right`}>Visits</th><th className={`${TH} text-right`}>Average battery at the call</th></tr></thead>
            <tbody>
              {why[main].map((r) => (
                <tr key={r.label} className="border-b border-white/[0.04] last:border-0">
                  <td className="px-1.5 py-1 text-[10.5px] text-ink">{r.label}</td><td className={`${TD} text-right`}>{numText(r.visits)}</td><td className={`${TD} text-right`}>{numText(r.battery, '%')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </Panel>
  );
}

/** Days a year in words a reader can hold: whole days, and the half where it tells. */
const daysText = (n: number): string => (n < 0.75 ? 'less than 1 day' : n < 1.25 ? '1 day' : `${n < 3 ? numText(Math.round(n * 2) / 2) : Math.round(n)} days`);
/** One size for the whole year, which is what a contract names: days a year that miss the standard, as the rules are and with the plan for cold days. */
function WholeYear({ of, standard, posts, pass }: { of: AllYear; standard: number; posts: number | null; pass: number }) {
  const p = of.plan, own = of.sizes.find((s) => s.fleet === of.size), sure = of.sure?.rows.find((r) => r.fleet === of.size), more = of.sizes.some((s) => s.plus5 !== null || s.plus10 !== null);
  const cell = (n: number | null) => <td className={`${TD} text-right`}>{n === null ? '' : numText(n)}</td>, t = of.twin, lot = of.personal?.rows.some((r) => r.away !== null) ?? false;
  const jan = own?.january, each = strictYear(of, pass, 'now'), eachPlan = strictYear(of, pass, 'plan'), alone = of.sizes.find((s) => s.fleet === of.personal?.fleet);      // `alone`: the robotaxis with no personal car beside them
  return (
    <Panel title="One size for the whole year" testId="capacity-all-year"
      note={`The days in a year on which each fleet misses the standard. The fast model ran ${of.years} Nashville years, each day with its own weather.${posts === null ? '' : ` The depot has ${posts} fast chargers.`}`}>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-white/[0.06]">
              <th className={TH}>Cars, all year</th><th className={`${TH} text-right`}>Rules as they are</th><th className={`${TH} text-right`}>With the plan for cold days</th>
              {more && <><th className={`${TH} text-right`}>Plan, +5 chargers</th><th className={`${TH} text-right`}>Plan, +10 chargers</th></>}
            </tr>
          </thead>
          <tbody>
            {of.sizes.map((s) => (
              <tr key={s.fleet} data-testid="capacity-all-year-row" className={`border-b border-white/[0.04] last:border-0 ${s.fleet === of.size ? 'font-semibold' : ''}`}>
                <td className={TD}>{s.fleet}{s.fleet === of.size && <span className="block font-sans text-[10px] font-normal leading-3"> for a contract</span>}</td>{cell(s.now)}{cell(s.plan)}{more && <>{cell(s.plus5)}{cell(s.plus10)}</>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {own && own.now !== null && jan?.now && (
        <p className="text-[11px] leading-4 text-ink" data-testid="capacity-january">
          January is the hardest month. With {carsText(own.fleet)}, {numText(jan.now.missed)} of the {numText(own.now)} missed days are January days. January meets the standard on {Math.round(jan.now.pct)} of 100 days.{jan.plan && ` With the plan for cold days, it is ${Math.round(jan.plan.pct)} of 100.`}
        </p>
      )}
      {each !== null && each !== of.size && (
        <p className="text-[11px] leading-4 text-ink" data-testid="capacity-strict-year">
          Here all days of the year count together. The test for a week is harder: each day of the week by itself, at least {pass} times in 100. By that test, the size for the year is {carsText(each)}.{eachPlan !== null && ` With the plan, it is ${carsText(eachPlan)}.`}
        </p>
      )}
      <p className="text-[11px] leading-4 text-ink" data-testid="capacity-cold-plan">
        {p.agreed ? 'The plan for cold days is agreed.' : 'The plan for cold days is a proposal. It is not agreed, and OTTO-Q does not use it.'} It starts when the average of a day is below {numText(p.under_c)} °C. That is about {Math.round(p.days)} days a year.
        {' '}OTTO-Q can then call a car early from {numText(p.early_pct)}% battery.{p.evening && ' These early calls begin in the evening before.'} A charge stops at {numText(p.charge_pct)}%. The owner of each car must agree to that.
      </p>
      {own && sure && (
        <p className="text-[11px] leading-4 text-ink" data-testid="capacity-all-year-sure">
          Nobody measured a winter at a real depot yet. So the fast model ran {of.sure!.sets} cases with many inputs wrong at the same time. With the plan, {carsText(own.fleet)} then miss {numText(sure.middle)} days a year in the middle case. In 1 case of 10, they miss more than {numText(sure.one_in_ten)}.
          {sure.now && ` Under the rules as they are, they miss ${numText(sure.now.middle)} days in the middle case. In 1 case of 10, they miss more than ${numText(sure.now.one_in_ten)}.`}
        </p>
      )}
      {t && (
        <p className="text-[11px] leading-4 text-ink" data-testid="capacity-freezing">
          The full twin ran one freezing Saturday with {carsText(t.now.fleet)}, two times. Under the rules as they are, {percentText(t.now.within)} of the charges started within {standard} minutes. The longest wait was {numText(t.now.longest, ' min')}.
          {' '}With the plan, {percentText(t.plan.within)} started within {standard} minutes, and the longest wait was {numText(t.plan.longest, ' min')}.
          {t.now.visits !== null && t.plan.visits !== null && ` Each car came home ${numText(t.plan.visits)} times that day, not ${numText(t.now.visits)}.`}
        </p>
      )}
      {of.personal && (
        <div className="space-y-1" data-testid="capacity-personal">
          <p className="text-[11px] leading-4 text-ink">
            Personal cars can live at the depot beside {of.personal.fleet} robotaxis. Each has its own parking place. It charges at night, on a charger that no robotaxi needs.
            {of.parking && ` The chargers are enough for them. The limit is the parking. The depot has ${of.parking.places} places, and ${of.parking.away} of the robotaxis already stand in another lot on an average night.`}
          </p>
          <table className="w-full border-collapse">
            <thead><tr className="border-b border-white/[0.06]"><th className={TH}>Personal cars</th><th className={`${TH} text-right`}>Days a year that miss, for the robotaxis, with the plan for cold days</th><th className={`${TH} text-right`}>Charges a night</th><th className={`${TH} text-right`}>Done in the same night</th>{lot && <th className={`${TH} text-right`}>Robotaxis in another lot at night</th>}</tr></thead>
            <tbody>
              {alone && alone.plan !== null && (
                <tr className="border-b border-white/[0.04]"><td className={TD}>0</td><td className={`${TD} text-right`}>{numText(alone.plan)}</td><td className={TD} /><td className={TD} />{lot && <td className={`${TD} text-right`}>{of.size === alone.fleet ? of.parking?.away ?? '' : ''}</td>}</tr>
              )}
              {of.personal.rows.map((r) => (
                <tr key={r.cars} className="border-b border-white/[0.04] last:border-0"><td className={TD}>{r.cars}</td><td className={`${TD} text-right`}>{numText(r.missed)}</td><td className={`${TD} text-right`}>{Math.round(r.a_night)}</td><td className={`${TD} text-right`}>{percentText(r.same_night)}</td>{lot && <td className={`${TD} text-right`}>{r.away ?? ''}</td>}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** The percent of a year's days on which each fleet size meets the standard: one line. And the months of the fleet for a contract, and of the fleet that holds every day of a mild week. */
function Year({ year, fleet, contract, standard, pass }: { year: NonNullable<Capacity['year']>; fleet: number | null; contract: number | null; standard: number; pass: number }) {
  const split = [...new Set([contract, fleet])].flatMap((n) => year.sizes.filter((s) => s.fleet === n && s.months.length === 12));
  const weakest = (m: number[]) => (Math.min(...m) < Math.max(...m) ? ` ${MONTH_NAMES[m.indexOf(Math.min(...m))]} is the weakest month.` : '');
  const first = Math.max(0, year.sizes.findIndex((s) => s.days_pct < 99.5) - 1), past = year.sizes.findIndex((s) => s.days_pct === 0);
  const rows = year.sizes.slice(first, past < 0 ? undefined : past + 1), most = yearFleet(year, pass), same = year.sizes.find((s) => s.fleet === fleet), other = same && same.fleet !== most?.fleet ? same : yearFleet(year, 50);
  return (
    <Panel title="One year, day by day" testId="capacity-year"
      note={`The fast model ran the ${numText(year.days)} days of ${year.years > 1 ? `${year.years} Nashville years` : 'a Nashville year'}. Each day has its own heat, cold and rain, and the riders of its day of the week. Rain makes the drives home later. It does not send a car home for a sensor clean.`}>
      <p className="text-[11px] leading-4 text-ink">
        {most && `${carsText(most.fleet)} is the largest fleet in this test that meets the standard on at least ${pass} of 100 days (${numText(most.days_pct)}%). `}
        {other && other.fleet !== most?.fleet && `${carsText(other.fleet)} meet it on ${numText(other.days_pct)}% of the days.`}
      </p>
      <p className="text-[10.5px] leading-4 text-ink">Percent of the days on which each fleet size meets the standard.</p>
      <div className="h-[150px] w-full" role="img" aria-label={rows.map((r) => `${carsText(r.fleet)}: ${numText(r.days_pct)}%`).join(', ')}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: -14 }}>
            <CartesianGrid stroke={INK.grid} vertical={false} />
            <XAxis dataKey="fleet" type="number" domain={['dataMin', 'dataMax']} tick={TICK} stroke={INK.base} tickLine={false} interval={0} ticks={rows.filter((r) => r.fleet % 50 === 0 || r.fleet === fleet).map((r) => r.fleet)} padding={{ left: 14, right: 6 }} />
            <YAxis tick={TICK} stroke={INK.base} tickLine={false} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v: number) => `${v}%`} />
            <Tooltip {...TIP} cursor={{ stroke: INK.base }} labelFormatter={(f) => `${f} cars`} formatter={(v: number) => [`${numText(v)}%`, 'Days that meet the standard']} />
            <Line type="linear" dataKey="days_pct" stroke={INK.blue} strokeWidth={2} dot={{ r: 4, fill: INK.blue, stroke: '#111317', strokeWidth: 2 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {split.length > 0 && (
        <div className="space-y-2" data-testid="capacity-months">
          {split.map((s) => (
            <div key={s.fleet} className="space-y-1">
              <p className="text-[10.5px] leading-4 text-ink">
                {carsText(s.fleet)}: the percent of the days of each month that meet the standard.{weakest(s.months)}{s.within === null ? '' : ` Over the whole year, ${percentText(s.within)} of the charges start within ${standard} minutes.`}
              </p>
              <div className="grid grid-cols-6 gap-1 sm:grid-cols-12">
                {s.months.map((m, k) => (
                  <span key={MONTHS[k]} className="rounded border border-white/[0.08] px-1 py-0.5 text-center text-[10px] text-ink">
                    {MONTHS[k]} <span className="block font-mono tabular-nums">{wholePercent(m)}</span>
                  </span>
                ))}
              </div>
            </div>
          ))}
          <p className="text-[10.5px] leading-4 text-ink">These numbers are rounded down, so 100% means each day of the month.</p>
        </div>
      )}
    </Panel>
  );
}

/** The fleet when every uncertain input is off at the same time: in how many of the cases each size still meets the standard. */
function Range({ cap, range, kind }: { cap: Capacity; range: NonNullable<Capacity['range']>; kind: string }) {
  const name = (fleet: number) => fleet === cap.promise?.fleet ? ', the size to promise' : fleet === cap.plan_with?.fleet ? ', the size to plan with' : fleet === cap.week ? ', the most' : '';
  return (
    <Panel title="If our inputs are wrong" testId="capacity-range"
      note={`Nobody measured these ${range.inputs.length ? `${range.inputs.length} ` : ''}inputs for this depot yet. So the fast model ran ${range.sets} cases in a ${kind}. In each case, all of them are different at the same time. The kinds of car and the rules stay the same. The ${cap.site ? `${cap.site.service_bays} ` : ''}service bays are not in this test.`}>
      {range.held.length > 0 && (
        <>
          <p className="text-[11px] leading-4 text-ink">In how many of the {range.sets} cases each fleet meets the standard:</p>
          <ul className="space-y-1.5" data-testid="capacity-held">
            {range.held.map((h) => (
              <li key={h.fleet} className="space-y-1 text-[11px] leading-4 text-ink">
                <span className="flex items-end justify-between gap-3">
                  <span className={`min-w-0 ${name(h.fleet) ? 'font-semibold' : ''}`}>{carsText(h.fleet)}{name(h.fleet)}</span><span className="whitespace-nowrap font-mono tabular-nums">{h.cases} of {range.sets}</span>
                </span>
                <span aria-hidden className="block h-2 rounded-r" style={{ width: `${(100 * h.cases) / range.sets}%`, background: INK.blue }} />
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="text-[11px] leading-4 text-ink">
        In {range.between === null ? '8 of 10' : `${range.between} of the ${range.sets}`} cases the most is between {numText(range.low)} and {carsText(range.high)}. The middle is {carsText(range.middle)}.
      </p>
      {cap.margin && cap.margin.also_if.length > 0 && (
        <div className="text-[11px] leading-4 text-ink" data-testid="capacity-margin">
          <p>One small error is enough to lower the most to {carsText(cap.margin.fleet)}. {cap.margin.also_if.length === 1 ? 'This one does it:' : 'Each of these does it:'}</p>
          <ul className="list-disc pl-4">{cap.margin.also_if.map((x) => <li key={x}>{x.charAt(0).toUpperCase() + x.slice(1)}</li>)}</ul>
        </div>
      )}
      {range.inputs.length > 0 && (
        <div className="text-[11px] leading-4 text-ink" data-testid="capacity-inputs">
          <p>These inputs change the number most:</p>
          <ul className="list-disc pl-4">{range.inputs.slice(0, 3).map((x) => <li key={x.input}>{x.input.charAt(0).toUpperCase() + x.input.slice(1).replace(/, against.*$/, '')}</li>)}</ul>
        </div>
      )}
      {cap.kinds_of_car.length > 0 && (
        <div className="text-[11px] leading-4 text-ink" data-testid="capacity-kinds-of-car">
          <p>The kinds of car change the number too. This is the most in a {kind} with other cars:</p>
          <ul className="list-disc pl-4">{cap.kinds_of_car.map((k) => <li key={k.what}>{capital(k.what)}: {k.least === null || k.least === k.largest ? '' : `${numText(k.least)} to `}{carsText(k.largest)}</li>)}</ul>
        </div>
      )}
    </Panel>
  );
}

/** The days of the week at the fleet sizes around the limit: how many of each meet the standard. */
/** "95 of 100 meet it" as "1 in 20 may miss it" */
const oneIn = (pass: number) => Math.round(100 / (100 - pass));

function Week({ day, limit, edge }: { day: CapacityDay; limit: number; edge: Capacity['edge'] }) {
  const rows = weekSizes(day, day.kind === 'mild week' ? edge?.week : []), of = rows.map((r) => r.week[0].days), weeks = Math.min(...of), most = Math.max(...of);      // the sizes at the edge have more weeks than the others, so the cells are shares
  const near = rows.filter((r) => !r.pass && r.week.every((w) => 100 * w.days_pass >= limit * w.days));      // each cell is at the mark or over it, and the size still does not count
  if (!rows.length) return null;
  return (
    <Panel title={`Each day of the week, ${day.kind}`} testId="capacity-days"
      note={`The fast model ran at least ${weeks} weeks for each fleet size${most > weeks ? `, and ${most} weeks for the sizes at the limit` : ''}. The table gives the percent of the Mondays, Tuesdays and so on that meet the standard. The numbers are rounded down, so 100% means each of them.`}>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead><tr className="border-b border-white/[0.06]"><th className={TH}>Cars</th>{rows[0].week.map((w) => <th key={w.day} className={`${TH} text-right`}>{w.day.slice(0, 3)}</th>)}<th className={`${TH} text-right`}>Result</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.fleet} className="border-b border-white/[0.04] last:border-0">
                <td className={TD}>{r.fleet}</td>
                {r.week.map((w) => <td key={w.day} className={`${TD} text-right ${100 * w.days_pass < limit * w.days ? 'font-semibold text-red-200' : ''}`}>{wholePercent((100 * w.days_pass) / w.days)}</td>)}
                <td className={`${TD} text-right`}><Verdict pass={r.pass} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[10.5px] leading-4 text-ink">A fleet meets the standard when each day of the week holds at least {limit} times in 100. Riders ask for the most cars on Friday and Saturday.{near.map((r) => ` With ${carsText(r.fleet)}, the weakest day is too near ${limit} in 100 to count.`)}</p>
    </Panel>
  );
}

function DayView({ day, standard, limit, edge, planning }: { day: CapacityDay; standard: number; limit: number; edge: Capacity['edge']; planning: Capacity['planning'] }) {
  const points = useMemo(() => curvePoints(day), [day]), model = useMemo(() => chanceCurve(day), [day]);
  const levels = usualLevels(day), head = headLevel(day), at = day.chance.find((c) => c.fleet === fleetOf(day));
  const [picked, setPicked] = useState<string | null>(null);
  const level = levels.find((l) => levelKey(l) === picked) ?? head;
  const others = otherRules(day), lone = others.find((o) => o.largest !== null && o.arm.startsWith('no planner'));      // a few days of the full twin, beside all the weeks of the fast model with the same fleet
  const weeks = planning && planning.kind === day.kind && lone ? [planning.day, ...planning.others].find((x) => x?.fleet === lone.largest) ?? null : null;
  const nameOf = (l: CapacityLevel) => {
    const again = levels.filter((x) => x.fleet === l.fleet && x.day === l.day).indexOf(l) > 0;
    return `${l.fleet}${l.day ? ` ${l.day}` : ''}${again ? (l.day ? ', other week' : ', other day') : ''}`;
  };
  return (
    <>
      <Panel title={`Wait for a charger, ${day.kind}`} testId="capacity-wait"
        note={`Minutes from the gate until the car has its charger, for each fleet size. If a car first waits in the city for a charger, those minutes count too.${model.length ? ` The average of at least ${numText(Math.min(...model.map((c) => c.days)))} days for each size, from the fast model.` : ''}`}>
        <Waits rows={model.length ? model : points} x="fleet" standard={standard} unit="cars" longest={model.length ? 'Longest of an average day' : undefined} />
        {at && at.longest !== null && (
          <p className="text-[10.5px] leading-4 text-ink" data-testid="capacity-longest">
            With {carsText(at.fleet)}, the longest wait of an average day is {numText(at.max, ' min')}. The longest wait in all {numText(at.days)} days is {numText(at.longest, ' min')}.
          </p>
        )}
      </Panel>
      <Week day={day} limit={limit} edge={edge} />
      {level && (
        <Panel title={`What ${carsText(level.fleet)} do ${level.day ? `on a ${level.day}` : 'in 24 hours'}`} note={`A car can take a rider ${percentText(availability(level))} of the day: it is out, or it stands ready at the depot.`}>
          {levels.length > 1 && (
            <div role="group" aria-label="Fleet size" className="flex flex-wrap gap-1">
              {levels.map((l) => (
                <button key={levelKey(l)} type="button" aria-pressed={l === level} onClick={() => setPicked(levelKey(l))}
                  className={`rounded border px-2 py-0.5 font-mono text-[10.5px] tabular-nums text-ink ${l === level ? 'border-white/50 bg-white/10' : 'border-white/15 hover:border-white/35'}`}>
                  {nameOf(l)}
                </button>
              ))}
            </div>
          )}
          <Hours level={level} />
          {level.in_city !== null && level.in_city.n > 0 && (
            <p className="text-[10.5px] leading-4 text-ink" data-testid="capacity-in-city">
              {carsText(level.in_city.n)} first waited in the city, parked, for a charger to open. The longest of these waits was {numText(level.in_city.max, ' min')}.
            </p>
          )}
          {level.mwh_a_day !== null && level.peak_kw !== null && (
            <p className="text-[10.5px] leading-4 text-ink" data-testid="capacity-energy">
              The chargers give the cars {numText(level.mwh_a_day, ' MWh')} in the day. In their highest quarter hour they give {numText(level.peak_kw / 1000, ' MW')}.
            </p>
          )}
          <p className="text-[10.5px] leading-4 text-ink">
            Riders get {percentText(level.rider_hours_met)} of the car-hours they ask for, up to 90% of the fleet.{level.all_riders_met !== null && ` Of all the car-hours they ask for, they get ${percentText(level.all_riders_met)}.`} When riders ask for fewer cars, cars rest away from the depot: up to {numText(level.rest_night)} at night and {numText(level.rest_day)} in the day.
          </p>
          {day.bay && (
            <p className="text-[10.5px] leading-4 text-ink" data-testid="capacity-bay">
              The service bays had {numText(day.bay.n)} {day.bay.n === 1 ? 'job' : 'jobs'} for repairs, tires and due upkeep in all these days. {percentText(day.bay.within)} started within {standard} minutes. The longest wait was {numText(day.bay.max, ' min')}.
              {day.bay.planned ? ` OTTO-Q also did ${numText(day.bay.planned)} upkeep jobs early, in an empty bay.` : ''}
            </p>
          )}
        </Panel>
      )}
      {level && <WhyHome level={level} />}
      {others.length > 0 && (
        <Panel title={`Other rules, ${day.kind}`} note="The same depot and the same riders. One rule changes." testId="capacity-others">
          <ul className="space-y-1 text-[11px] text-ink">
            {others.map((o) => (
              <li key={o.arm} className="flex justify-between gap-3">
                <span className="min-w-0">{o.arm.charAt(0).toUpperCase() + o.arm.slice(1)}</span>
                <span className="whitespace-nowrap font-mono tabular-nums">{o.largest === null ? `${carsText(o.failed)}: does not meet it` : `${carsText(o.largest)}: ${o.days === 1 ? '1 day meets it' : `${o.days} days meet it`}`}</span>
              </li>
            ))}
          </ul>
          {weeks && (
            <p className="text-[10.5px] leading-4 text-ink" data-testid="capacity-lone-days">
              A few days say little. The fast model ran {numText(weeks.weeks)} weeks with {carsText(weeks.fleet)} and no planner. Only {numText(weeks.never)} of the {numText(weeks.weeks)} {weeks.name}s meet the standard.{planning?.never ? ` So without the planner, the most is ${carsText(planning.never)}.` : ''}
            </p>
          )}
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
          {bays.saturday === null ? 'The' : 'On an average day, the'} bays meet the standard up to about {carsText(bays.largest)}.{bays.saturday !== null && ` On a Saturday, the limit is about ${carsText(bays.saturday)}.`} With more cars, more than {limit} of 100 jobs wait more than {standard} minutes.
        </p>
      )}
      <p className="text-[10.5px] leading-4 text-ink">Of 100 jobs, how many wait more than {standard} minutes, for each fleet size. Early upkeep is not in the count.</p>
      <div className="h-[150px] w-full" role="img" aria-label={rows.map((r) => `${carsText(r.fleet)}: ${numText(r.late)} of 100`).join(', ')}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 50, bottom: 0, left: -18 }}>
            <CartesianGrid stroke={INK.grid} vertical={false} />
            <XAxis dataKey="fleet" type="number" domain={['dataMin', 'dataMax']} tick={TICK} stroke={INK.base} tickLine={false} ticks={rows.map((r) => r.fleet)} padding={{ left: 14, right: 6 }} />
            <YAxis tick={TICK} stroke={INK.base} tickLine={false} domain={[0, top]} ticks={Array.from({ length: top / 5 + 1 }, (_, i) => i * 5)} />
            <Tooltip {...TIP} cursor={{ stroke: INK.base }} labelFormatter={(f) => `${f} cars`}
              formatter={(v: number, _n, p) => [`${numText(v)} of 100. ${numText((p.payload as Bays['sizes'][number]).jobs)} jobs a day, average wait ${numText((p.payload as Bays['sizes'][number]).avg, ' min')}`, 'Wait too long']} />
            <ReferenceLine y={limit} stroke="#fff" strokeDasharray="4 3" label={{ value: `${limit} of 100`, position: 'right', fontSize: 10, fill: INK.axis }} />
            <Line type="linear" dataKey="late" stroke={INK.blue} strokeWidth={2} dot={{ r: 4, fill: INK.blue, stroke: '#111317', strokeWidth: 2 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}

/** For each fleet size, how many cars can come home in the same minute. */
function AtOnce({ once, worst, fleet, standard, pass }: { once: NonNullable<Capacity['at_once']>; worst: Capacity['worst_hour']; fleet: number | null; standard: number; pass: number }) {
  const mine = once.most.find((m) => m.fleet === fleet), like = mine ? once.most.filter((m) => m.cars === mine.cars) : [];
  return (
    <Panel title="How many cars can come home at once" testId="capacity-at-once"
      note={`OTTO-Q calls the emptiest cars home in the same minute, at 5 PM Central on a mild weekday. The fast model ran ${numText(once.days)} days for each fleet size.`}>
      <p className="text-[10.5px] leading-4 text-ink">The most cars at once, with at least {pass} of 100 of them at a charger within {standard} minutes.{like.length > 1 && mine && mine.cars > 0 && ` From ${like[0].fleet} to ${carsText(like[like.length - 1].fleet)}, the answer is the same: ${mine.cars} at once.`}</p>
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
      {worst && fleet !== null && (
        <p className="text-[11px] leading-4 text-ink" data-testid="capacity-worst-hour">
          Other hours have less room. The fast model tried {worst.hours} hours of a day. With {carsText(fleet)}, the most at the worst hour is {worst.days.map((d) => `${d.cars ? d.cars : `fewer than ${worst.least}`} on a ${d.day}`).join(' and ')}.
        </p>
      )}
    </Panel>
  );
}

/** The days of the full twin in air far from the usual air of their season: one meets the standard and one does not, and both are on the page. */
function Hard({ days, standard }: { days: HardDay[]; standard: number }) {
  return (
    <Panel title="Hard days in the full twin" note="The air is far from the usual air of the season. These days count for no fleet size." testId="capacity-hard">
      <ul className="space-y-1.5">
        {days.map((d) => (
          <li key={`${d.run} ${d.day}`} className="space-y-0.5 text-[11px] leading-4 text-ink">
            <span className="flex items-start justify-between gap-3">
              <span className="min-w-0 font-semibold">{d.day}, {numText(d.air_c)} °C{d.rain_mm === null ? '' : ` and ${numText(Math.round(d.rain_mm))} mm of rain`}, {carsText(d.fleet)}</span><Verdict pass={d.meets} />
            </span>
            <span className="block">{percentText(d.within)} of the {numText(d.n)} charges started within {standard} minutes. The longest wait was {numText(d.max === null ? null : Math.round(d.max), ' min')}. Run {shortRunId(d.run)}.</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** The fast model's fleets count the chargers and the wash bays. A table that goes past the fleet at which the service bays end says so. */
function BaysToo({ bays, count, most }: { bays: Bays | null; count: number | null; most: number }) {
  return !bays || bays.saturday === null || most <= bays.saturday ? null : (
    <p className="text-[10.5px] leading-4 text-ink" data-testid="capacity-bays-too">
      These sizes count the chargers and the wash bays only. On a Saturday, the {count === null ? '' : `${count} `}service bays reach their limit at about {carsText(bays.saturday)}. A larger fleet needs one more service bay.
    </p>
  );
}

/** The same depot, cars and riders under each way of calling a car home: one bar a way, named above it. */
function Planning({ plan, pass, bays, count }: { plan: NonNullable<Capacity['planning']>; pass: number; bays: Bays | null; count: number | null }) {
  const top = Math.max(...plan.steps.map((s) => s.largest));
  return (
    <Panel title="What the planner adds" testId="capacity-planning"
      note={`The largest fleet that meets the standard in a ${plan.kind}${plan.kind.endsWith('week') ? `: each day of the week at least ${pass} times in 100` : ''}. Only the way to call the cars home changes. The fast model ran at least ${numText(plan.days)} days for each size near the limit.`}>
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
      {plan.day && plan.day.planner > plan.day.never && (
        <p className="mt-2 text-[11px] leading-4 text-ink">
          With {carsText(plan.day.fleet)}, the planner helps most on a {plan.day.name}. The fast model ran the same {numText(plan.day.weeks)} weeks for each way.
          With the planner, {numText(plan.day.planner)} of these {plan.day.name}s meet the standard. With the simple rule, {numText(plan.day.simple)} do. With no early call, for a charge or for a sensor clean, {numText(plan.day.never)} do.
        </p>
      )}
      <BaysToo bays={bays} count={count} most={top} />
    </Panel>
  );
}

/** The owner of a car decides at which battery it comes home for a charge: what the depot looks after if every car used one window. The rule of this page is in bold. */
function Returns({ of, pass, bays, count }: { of: NonNullable<Capacity['returns']>; pass: number; bays: Bays | null; count: number | null }) {
  const rule = of.rows.find((r) => r.rule)!, exact = of.rows.some((r) => r.latest === r.earliest);
  const cars = (r: (typeof of.rows)[number]) => r.largest[0] ?? 0, plain = of.rows.filter((r) => !r.works_on);      // the first season, which is the mild one
  const wider = plain.filter((r) => r.latest === rule.latest && r.earliest > rule.earliest && cars(r) > cars(rule)).sort((a, b) => a.earliest - b.earliest);
  const higher = plain.filter((r) => r.latest > rule.latest && r.earliest - r.latest === rule.earliest - rule.latest).sort((a, b) => a.latest - b.latest);
  const stop = higher.findIndex((r) => cars(r) !== cars(rule)), same = (stop < 0 ? higher : higher.slice(0, stop)).at(-1);      // the highest window as wide as the rule, before the first that holds another number
  return (
    <Panel title="What a return percentage costs" testId="capacity-returns"
      note={`The largest fleet, if each car comes home for a charge in the same battery window. Each day of the week meets the standard at least ${pass} times in 100. These numbers come from the fast model.`}>
      <p className="text-[11px] leading-4 text-ink">
        The owner of a car decides at which battery it comes home for a charge. The rule on this page is {rule.latest} to {rule.earliest}%. At {rule.latest}%, OTTO-Q calls the car at once. From {rule.earliest}% down, it can call the car early.
        A car that comes home with more battery comes home more often.
        {wider.length > 0 && ` A wider window holds more cars. In a ${of.kinds[0]}, ${wider.map((r) => `${r.latest} to ${r.earliest}% holds ${carsText(cars(r))}`).join(', and ')}.${same ? ` In that week, a higher window of the same width holds the same number, up to ${same.earliest}%.` : ''}`}
        {exact && ' An owner can also name one number. OTTO-Q then calls the car for a charge at that number, and never early. It still plans the sensor cleans.'}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-white/[0.06]">
              <th className={TH}>Battery at the call</th>
              {of.kinds.map((k) => <th key={k} className={`${TH} text-right`}>{k.charAt(0).toUpperCase() + k.slice(1)}</th>)}
              <th className={`${TH} text-right`}>Visits a car a day</th>
            </tr>
          </thead>
          <tbody>
            {of.rows.map((r) => (
              <tr key={`${r.latest} ${r.earliest} ${r.works_on}`} data-testid="capacity-return-row" className={`border-b border-white/[0.04] last:border-0 ${r.rule ? 'font-semibold' : ''}`}>
                <td className="px-1.5 py-1 text-[10.5px] text-ink">{r.latest === r.earliest ? `Exactly ${r.latest}%, never earlier for a charge` : `${r.latest} to ${r.earliest}%`}{r.works_on && `. At ${r.latest}%, the car works until a charger is almost free`}{r.rule && ' (the rule on this page)'}</td>
                {r.largest.map((n, i) => <td key={of.kinds[i]} className={`${TD} text-right`}>{n === null ? 'No size tested' : carsText(n)}</td>)}
                <td className={`${TD} text-right`}>{r.visits === null ? numText(null) : r.visits.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {of.rows.map((r) => r.near && (
        <p key={`near ${r.latest}`} className="text-[10.5px] leading-4 text-ink" data-testid="capacity-near">
          At exactly {r.latest}%, fleets of {r.near.least} to {carsText(r.near.most)} miss the standard by only a little in a {of.kinds[0]}. They meet it on {r.near.from} to {r.near.to} of 100 {r.near.day}s.
        </p>
      ))}
      <BaysToo bays={bays} count={count} most={Math.max(...of.rows.map(cars))} />
    </Panel>
  );
}

/** Failures of an evening in the fast model: the largest fleet that still meets the standard on that day. The largest size tested is not a limit, and the text does not call it one. */
const brokenText = (b: Capacity['broken'][number]): string =>
  b.holds === null ? `No fleet of ${carsText(b.least)} or more.` : b.holds >= b.most ? `Each fleet tested, up to ${carsText(b.most)}.` : `A fleet of up to ${carsText(b.holds)}.`;

/** A day that lost a transformer, against the same day without the failure. */
function Failure({ o, count, standard, broken, limit }: { o: Outage; count: number | null; standard: number; broken: Capacity['broken']; limit: number | null }) {
  const clock = (t: string) => new Date(t).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' });
  return (
    <Panel title="A transformer fails" testId="capacity-outage"
      note={`${o.posts_stopped}${count === null ? '' : ` of ${count}`} chargers stop from ${clock(o.from)} to ${clock(o.to)} Central, with ${carsText(o.fleet)} in the fleet. This is one day of the full twin, run ${shortRunId(o.run)}.`}>
      {(o.older || (limit !== null && o.fleet > limit)) && (
        <p className="text-[11px] leading-4 text-ink" data-testid="capacity-older">
          {[o.older && 'This day ran under older rules of the lab.', limit !== null && o.fleet > limit && `${carsText(o.fleet)} are more than the limit of ${carsText(limit)}.`].filter(Boolean).join(' ')}
        </p>
      )}
      <p className="text-[11px] leading-4 text-ink">
        {percentText(o.with.within)} of the charges of the day still start within {standard} minutes. Without the failure it is {percentText(o.without.within)}. The longest wait is {numText(o.with.max, ' min')}, not {numText(o.without.max, ' min')}. Riders get {percentText(o.with.rider_hours_met)} of the car-hours they ask for.
      </p>
      {broken.length > 0 && (
        <div className="text-[11px] leading-4 text-ink" data-testid="capacity-broken">
          <p>The fast model ran {numText(broken[0].days)} days with a failure for each fleet size. These fleets still meet the standard on that day:</p>
          <ul className="list-disc pl-4">{broken.map((b) => <li key={b.what}>With {b.what}: {brokenText(b).charAt(0).toLowerCase() + brokenText(b).slice(1)}</li>)}</ul>
        </div>
      )}
    </Panel>
  );
}

function Surge({ rows, standard }: { rows: SurgePoint[]; standard: number }) {
  if (!rows.length) return null;
  return (
    <Panel title="Many cars at once" testId="capacity-surge"
      note={`OTTO-Q calls this many cars home in the same minute, at 5 PM Central, with ${carsText(rows[0].fleet)} in the fleet. This is one Wednesday of the full twin, run ${shortRunId(rows[0].run)}. The numbers are the minutes that they wait for a charger.`}>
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
          {['Day', 'Cars', 'Standard', 'Rules', 'Charger wait: average, 95 of 100, longest', `Every job within ${cap.standard_min} min`, 'Riders served, up to 90% of the fleet', 'Can take a rider', 'Visits a car', 'Run'].map((h) => <th key={h} className={TH}>{h}</th>)}
        </tr></thead>
        <tbody>
          {cap.days.flatMap((d) => d.levels.map((l) => (
            <tr key={levelKey(l)} data-testid="capacity-row" data-run={l.run} className="border-b border-white/[0.04] last:border-0">
              <td className={TD}>{d.kind}{l.day ? `, ${l.day}` : ''}</td><td className={TD}>{l.fleet}</td><td className={TD} title={l.fails_on.join(', ')}><Verdict pass={l.pass} /></td><td className={TD}>{l.arm || 'usual'}</td>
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
  const allYear = cap.year?.sizes.find((x) => x.fleet === cap.promise?.fleet), planYear = cap.year?.sizes.find((x) => x.fleet === cap.plan_with?.fleet);
  const mostYear = cap.year?.sizes.find((x) => x.fleet === cap.week && x !== allYear && x !== planYear);
  const one = cap.all_year, own = one?.sizes.find((x) => x.fleet === one.size);
  return (
    <div className="space-y-3" data-testid="capacity-view">
      <div className="space-y-1 px-0.5">
        {one && own && (
          <p className="text-[12.5px] leading-5 text-ink" data-testid="capacity-contract">
            One size for the whole year: <span className="font-semibold">{carsText(own.fleet)}</span>. A contract runs all year, so this is the size for a contract.
            {own.plan !== null && ` With a plan for cold days, ${carsText(own.fleet)} miss the standard on about ${daysText(own.plan)} a year.`}{own.now !== null && own.plan !== null && ` Without the plan, they miss it on about ${daysText(own.now)}.`}
            {!one.plan.agreed && ' The plan is a proposal.'}{cap.week !== null && cap.week > own.fleet && ' In warm months, the depot can look after more cars.'}
          </p>
        )}
        <h3 className="text-[13px] font-semibold text-ink">{one && own ? 'The most, in a mild week' : 'The largest fleet that one depot looks after'}</h3>
        {cap.week !== null && (
          <p className="text-[12.5px] leading-5 text-ink" data-testid="capacity-week">
            {cap.edge ? 'About ' : ''}<span className="font-semibold">{carsText(cap.week)}</span> {cap.edge ? 'in' : 'on every day of'} a mild week. Riders ask for the most cars on Friday and Saturday.
            {cap.edge && ` ${carsText(cap.week)} is the limit: about 1 ${cap.edge.day} in ${cap.edge.one_in} does not meet the standard.`}
            {cap.edge?.under && ` With ${carsText(cap.edge.under.fleet)} it is 1 in ${cap.edge.under.one_in}.`}
            {cap.edge?.over && ` With ${carsText(cap.edge.over.fleet)} it is 1 in ${cap.edge.over.one_in}${cap.edge.over.one_in < oneIn(cap.pass_pct) ? ', and that is too many' : `. That is too near the mark of 1 in ${oneIn(cap.pass_pct)}`}.`}
            {cap.way_back !== null && ` This does not count the time of the drive back to the riders. With that time, the limit is ${carsText(cap.way_back)}.`}
          </p>
        )}
        {cap.week !== null && cap.plan_with && cap.promise && (
          <p className="text-[12.5px] leading-5 text-ink" data-testid="capacity-promise">
            That is the most, if each input is correct. Nobody measured the inputs at a real depot yet. <span className="font-semibold">{carsText(cap.plan_with.fleet)}</span> is the size to plan with in mild weather. It meets the standard in {cap.plan_with.cases} of {cap.plan_with.of} cases with many inputs wrong at the same time. <span className="font-semibold">{carsText(cap.promise.fleet)}</span> is the size to promise in mild weather. It meets the standard in {cap.promise.cases === cap.promise.of ? 'all' : cap.promise.cases} of these cases.
            {allYear && planYear && ` Over a whole year, ${carsText(allYear.fleet)} meet the standard on ${numText(allYear.days_pct)}% of the days, ${mostYear ? '' : 'and '}${carsText(planYear.fleet)} on ${numText(planYear.days_pct)}%${mostYear ? `, and ${carsText(mostYear.fleet)} on ${numText(mostYear.days_pct)}%` : ''}.`}
          </p>
        )}
        <p className="text-[11px] leading-4 text-ink">
          {s ? `The depot as built: ${s.posts} fast chargers, ${s.wash_bays} wash bays and ${s.service_bays} service bays. ` : ''}
          The standard: at least {cap.pass_pct} of 100 charges, and at least {cap.pass_pct} of 100 washes, start within {cap.standard_min} minutes{model && cap.week === null ? `, on at least ${cap.pass_pct} of 100 days` : ''}. The time starts when the car is at the depot and is free for the job.{cap.drive_home !== null && ` The drive home comes before that. It takes ${numText(cap.drive_home)} minutes on average.`}{cap.riders_pct !== null && ` From 8 AM to 10 PM, riders must get at least ${numText(cap.riders_pct)}% of the car-hours they ask for. On some very cold days, the cars cannot give that much, even with a charger for each car. The mark is then ${numText(cap.riders_pct)}% of what they can give. No car can use up its battery.`} {model && cap.week !== null && `${one ? 'For a week, each' : 'Each'} day of the week must meet it at least ${cap.pass_pct} times in 100. `}{one && 'For a year, all days count together. '}Each number is the largest fleet tested that meets it.
        </p>
      </div>
      {one && <WholeYear of={one} standard={cap.standard_min} posts={s?.posts ?? null} pass={cap.pass_pct} />}
      <Kinds cap={cap} picked={day.kind} onPick={setKind} />
      <RecordedDays />
      {cap.year && <Year year={cap.year} fleet={cap.week} contract={one?.size ?? null} standard={cap.standard_min} pass={cap.pass_pct} />}
      {cap.hard.length > 0 && <Hard days={cap.hard} standard={cap.standard_min} />}
      {cap.range && <Range cap={cap} range={cap.range} kind={cap.days[0].kind} />}
      <DayView key={day.kind} day={day} standard={cap.standard_min} limit={cap.pass_pct} edge={cap.edge} planning={cap.planning} />
      {cap.planning && <Planning plan={cap.planning} pass={cap.pass_pct} bays={cap.bays} count={s?.service_bays ?? null} />}
      {cap.returns && <Returns of={cap.returns} pass={cap.pass_pct} bays={cap.bays} count={s?.service_bays ?? null} />}
      {cap.bays && <ServiceBays bays={cap.bays} count={s?.service_bays ?? null} limit={100 - cap.pass_pct} standard={cap.standard_min} />}
      {cap.at_once && <AtOnce once={cap.at_once} worst={cap.worst_hour} fleet={cap.week} standard={cap.standard_min} pass={cap.pass_pct} />}
      <Surge rows={cap.surge} standard={cap.standard_min} />
      {cap.outage.map((o, i) => <Failure key={o.run} o={o} count={s?.posts ?? null} standard={cap.standard_min} broken={i ? [] : cap.broken} limit={cap.week} />)}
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
  const froze = cap?.all_year?.twin ? [cap.all_year.twin.now, cap.all_year.twin.plan].filter((d) => !cap.hard.some((h) => h.run === d.run)).length : 0;      // the freezing days that the list of hard days does not hold
  const n = cap ? cap.days.reduce((a, d) => a + d.levels.length, cap.hard.length) + froze : 0;
  const fast = cap?.days.reduce((a, d) => a + d.chance.reduce((b, c) => b + c.days, 0), cap.year ? cap.year.days * cap.year.sizes.length : 0) ?? 0;      // the year is played once for each fleet size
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
