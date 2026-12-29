// ============================================================================
// TwinCapacityTab — how many cars this depot can take in a day before the wait for a post breaks.
//
// Chase, 2026-12-28: "how many vehicles MAX can we service any given day ... several hundred ... see at what point we
// truly break or wait times become way too long." The answer is measured in the research lab (otto-q-core
// lab/research/p4_max_throughput): the production engine, copied privately and run unpaced, one 24-hour day per fleet
// size and seed, the fleet grown from the twin's 116 cars to several hundred on the depot AS BUILT (its 30 posts, its
// robots, its bays). This tab draws that curve.
//
// RESEARCH, NOT LIVE: the banner stands above everything, and this tab reads no run and no snapshot of the live depot.
// It reads the curve from the research feed when the feed carries it (finding CAPACITY_SLUG), and otherwise the reading
// bundled with the app; it says which, and when the lab read it. With neither, it says there is no reading yet.
//
// What it shows, top to bottom: the verdict in four tiles; the share of visits plugged in within the 30-minute contract
// wait at each fleet size; the wait itself (median and 95th percentile); the visits the depot took in the day; one
// fleet size's day half hour by half hour (the line for a post against the posts charging); and the table every chart
// is drawn from. One y-axis per chart. Words and numbers: src/lib/capacity.ts. This file only draws.
// ============================================================================
import { useMemo, useState, type ReactNode } from 'react';
import { FlaskConical } from 'lucide-react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useResearchFeed } from '@/hooks/useResearchFeed';
import {
  BAND_LABEL, POST_STATE_LABEL, POST_STATE_ORDER, baseLevels, curveFromFeed, curvePoints, levelLabel, numText, rangeText, readCapacityCurve, shapePoints,
  type CapacityBand, type CapacityCurve, type CapacityLevel, type CapacitySite, type PostStates,
} from '@/lib/capacity';
import { ctTime, shortRunId } from '@/lib/research';
import bundled from '@/data/capacityCurve.json';

/** The reading committed with the app: the lab's capacity_curve.json. Null while that file holds no checked curve. */
export const BUNDLED_CURVE: CapacityCurve | null = readCapacityCurve(bundled);

// Chart inks for the cockpit's dark panel. Series: blue, orange (fixed order). Status colours only ever with a word.
const INK = { axis: '#9c9c9c', grid: '#303030', base: '#474747', blue: '#338ced', orange: '#e76624', aqua: '#00a888' };
const BAND_TONE: Record<CapacityBand, string> = {
  comfortable: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200',
  strained: 'border-amber-400/35 bg-amber-400/10 text-amber-200',
  broken: 'border-brand-red/40 bg-brand-red/10 text-red-200',
};
const TICK = { fontSize: 10, fill: INK.axis };
const TIP = {
  contentStyle: { background: '#14161A', border: '1px solid #303030', borderRadius: 6, fontSize: 11, color: '#efefef' },
  labelStyle: { color: '#efefef', fontWeight: 600 },
  itemStyle: { color: '#efefef' },
} as const;

// ── pieces ──────────────────────────────────────────────────────────────────

function Banner() {
  return (
    <div
      role="note"
      data-testid="capacity-banner"
      className="flex items-start gap-2 rounded border border-dashed border-amber-300/50 bg-amber-300/[0.08] px-2.5 py-2"
    >
      <FlaskConical size={14} aria-hidden className="mt-0.5 shrink-0 text-amber-300" />
      <p className="min-w-0 text-[11.5px] leading-5 text-ink">
        <span className="font-semibold text-amber-200">Research. Not live.</span>{' '}
        Lab days on a private copy of the engine, at fleet sizes the live depot does not hold. Nothing here changes the depot.
      </p>
    </div>
  );
}

function Tile({ id, label, value, note }: { id: string; label: string; value: string; note: string }) {
  return (
    <div data-testid={`capacity-tile-${id}`} className="min-w-0 rounded-lg border border-white/[0.06] bg-canvas-panel p-2.5">
      <div className="font-display text-[9px] uppercase tracking-[0.08em] text-ink-dim">{label}</div>
      <div className="mt-1 font-mono text-[22px] font-semibold leading-none tabular-nums text-ink">{value}</div>
      <div className="mt-1.5 text-[10.5px] leading-4 text-ink-dim">{note}</div>
    </div>
  );
}

function Figure({ title, note, legend, children }: { title: string; note: string; legend?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-1.5 rounded-lg border border-white/[0.06] bg-canvas-panel p-3">
      <h4 className="text-[12.5px] font-semibold leading-snug text-ink">{title}</h4>
      <p className="text-[10.5px] leading-4 text-ink-dim">{note}</p>
      {legend}
      <div className="h-[170px] w-full">{children}</div>
    </section>
  );
}

function Legend({ items }: { items: { color: string; label: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-ink">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-0.5 w-3 rounded" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

function BandBadge({ band }: { band: CapacityBand }) {
  return (
    <span data-testid="capacity-band" className={`rounded border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.06em] ${BAND_TONE[band]}`}>
      {BAND_LABEL[band]}
    </span>
  );
}

function Verdict({ site, contract }: { site: CapacitySite; contract: number }) {
  const v = site.verdict;
  const levels = baseLevels(site);
  const best30 = levels.reduce<number | null>((m, l) => {
    const x = l.best_30_min.plugged_in?.[1] ?? null;
    return x !== null && (m === null || x > m) ? x : m;
  }, null);
  const largest = levels[levels.length - 1]?.fleet ?? null;
  return (
    <div className="grid grid-cols-2 gap-2">
      <Tile
        id="comfortable"
        label="Largest comfortable fleet"
        value={numText(v.largest_comfortable_fleet, ' cars')}
        note={`At least 95% of visits on a post within ${contract} minutes of the gate, every seed. ${rangeText(v.visits_a_day_at_largest_comfortable_fleet)} visits that day.`}
      />
      <Tile
        id="broken"
        label="Where it breaks"
        value={v.first_broken_fleet === null ? `Not by ${numText(largest)}` : numText(v.first_broken_fleet, ' cars')}
        note={
          v.first_broken_fleet === null
            ? 'No fleet size tested fell below 80% within the contract wait.'
            : `The first fleet size tested with under 80% of visits within the contract wait. First below 95%: ${numText(v.first_fleet_not_comfortable)} cars.`
        }
      />
      <Tile
        id="most"
        label="Most visits in one day"
        value={numText(v.most_visits_in_any_day)}
        note="The most car visits the depot as built took in any lab day, at any wait."
      />
      <Tile
        id="best30"
        label="Best 30 minutes"
        value={numText(best30, ' cars')}
        note="The most cars put on a post in any half hour of any lab day."
      />
    </div>
  );
}

function LevelPicker({ levels, fleet, onPick }: { levels: CapacityLevel[]; fleet: number; onPick: (f: number) => void }) {
  return (
    <div role="group" aria-label="Fleet size" className="flex flex-wrap gap-1">
      {levels.map((l) => (
        <button
          key={l.fleet}
          type="button"
          aria-pressed={l.fleet === fleet}
          onClick={() => onPick(l.fleet)}
          className={`rounded border px-2 py-0.5 font-mono text-[10.5px] tabular-nums transition-colors ${
            l.fleet === fleet ? 'border-white/40 bg-white/10 text-ink' : 'border-white/10 text-ink-dim hover:text-ink'
          }`}
        >
          {l.fleet}
        </button>
      ))}
    </div>
  );
}

function DayShape({ level, posts }: { level: CapacityLevel; posts: number | null }) {
  const points = useMemo(() => shapePoints(level.shape), [level.shape]);
  if (points.length === 0) return <p className="text-[11px] text-ink-dim">The lab kept no half-hour shape for this fleet size.</p>;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={points} margin={{ top: 6, right: 8, bottom: 0, left: -18 }}>
        <CartesianGrid stroke={INK.grid} vertical={false} />
        <XAxis dataKey="at" tick={TICK} stroke={INK.base} interval={7} tickLine={false} />
        <YAxis tick={TICK} stroke={INK.base} tickLine={false} allowDecimals={false} />
        <Tooltip {...TIP} cursor={{ stroke: INK.base }} />
        {posts !== null && (
          <ReferenceLine y={posts} stroke={INK.base} strokeDasharray="4 3" label={{ value: `${posts} posts`, position: 'insideTopRight', fontSize: 10, fill: INK.axis }} />
        )}
        <Area type="monotone" dataKey="line" name="In line for a post" stroke={INK.orange} strokeWidth={2} fill={INK.orange} fillOpacity={0.18} isAnimationActive={false} />
        <Line type="monotone" dataKey="charging" name="Charging" stroke={INK.blue} strokeWidth={2} dot={false} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

// Posts by state: identity colours in fixed order; the two that are not capacity (out after a fault, free) are greys.
const POST_STATE_INK: Record<keyof PostStates, string> = {
  charging: INK.blue,
  held_not_charging: INK.orange,
  reserved_empty: INK.aqua,
  free_after_fault: '#8a8a8a',
  free: '#474747',
};

/** One bar the width of the site's posts, split by what they were doing while cars waited. Every part is named with its count. */
function PostsWhileWaiting({ level }: { level: CapacityLevel }) {
  const p = level.posts_while_waiting;
  if (!p) {
    return (
      <p data-testid="capacity-posts-none" className="text-[11px] leading-5 text-ink-dim">
        At {level.fleet} cars the line for a post never reached 5 cars, so there is nothing to split.
      </p>
    );
  }
  const total = POST_STATE_ORDER.reduce((a, k) => a + p[k], 0);
  return (
    <div data-testid="capacity-posts" className="space-y-2">
      <div className="flex h-4 w-full gap-[2px] overflow-hidden rounded" role="img" aria-label={POST_STATE_ORDER.map((k) => `${POST_STATE_LABEL[k]} ${numText(p[k])}`).join(', ')}>
        {POST_STATE_ORDER.filter((k) => p[k] > 0).map((k) => (
          <span key={k} title={`${POST_STATE_LABEL[k]}: ${numText(p[k])} posts`} style={{ width: `${(p[k] / total) * 100}%`, background: POST_STATE_INK[k] }} />
        ))}
      </div>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10.5px] text-ink">
        {POST_STATE_ORDER.map((k) => (
          <li key={k} className="flex items-center gap-1.5">
            <span aria-hidden className="h-2 w-2 shrink-0 rounded-sm" style={{ background: POST_STATE_INK[k] }} />
            <span className="min-w-0 flex-1 text-ink-dim">{POST_STATE_LABEL[k]}</span>
            <span className="font-mono tabular-nums">{numText(p[k])}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LevelsTable({ levels }: { levels: CapacityLevel[] }) {
  const th = 'px-1.5 py-1 text-left font-display text-[9px] font-normal uppercase tracking-[0.06em] text-ink-dim';
  const td = 'px-1.5 py-1 font-mono text-[10.5px] tabular-nums text-ink whitespace-nowrap';
  return (
    <div className="overflow-x-auto rounded-lg border border-white/[0.06] bg-canvas-panel">
      <table data-testid="capacity-table" className="w-full border-collapse">
        <thead>
          <tr className="border-b border-white/[0.06]">
            <th className={th}>Fleet</th>
            <th className={th}>Verdict</th>
            <th className={th}>Visits a day</th>
            <th className={th}>Within the wait</th>
            <th className={th}>Wait p50 / p95</th>
            <th className={th}>Gate to leaving p50</th>
            <th className={th}>Best 30 min</th>
            <th className={th}>Posts charging</th>
            <th className={th}>Left short</th>
            <th className={th}>Seeds</th>
          </tr>
        </thead>
        <tbody>
          {levels.map((l) => (
            <tr key={`${l.fleet}-${l.tag}`} data-testid="capacity-row" data-fleet={l.fleet} className="border-b border-white/[0.04] last:border-0">
              <td className={td}>{levelLabel(l)}</td>
              <td className={td}><BandBadge band={l.band} /></td>
              <td className={td}>{rangeText(l.visits_a_day)}</td>
              <td className={td}>{rangeText(l.within_contract_wait_pct, '%')}</td>
              <td className={td}>{rangeText(l.wait_from_gate_min.p50)} / {rangeText(l.wait_from_gate_min.p95, ' min')}</td>
              <td className={td}>{rangeText(l.gate_to_leaving_min.p50, ' min')}</td>
              <td className={td}>{rangeText(l.best_30_min.plugged_in)}</td>
              <td className={td}>{rangeText(l.posts_charging_share_pct, '%')}</td>
              <td className={td}>{l.left_below_target + l.left_with_needed_service_open}</td>
              <td className={td}>{l.seeds.length}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SiteView({ site, curve }: { site: CapacitySite; curve: CapacityCurve }) {
  const levels = baseLevels(site);
  const points = useMemo(() => curvePoints(site), [site]);
  const firstStrained = site.verdict.first_fleet_not_comfortable;
  const [picked, setPicked] = useState<number | null>(null);
  const fleet = picked ?? firstStrained ?? levels[levels.length - 1]?.fleet ?? 0;
  const level = levels.find((l) => l.fleet === fleet) ?? levels[0];
  const posts = Number.parseInt(site.site, 10);
  const sat = site.verdict.saturated;
  const whatIfs = site.levels.filter((l) => l.tag);
  return (
    <div className="space-y-3" data-testid="capacity-site">
      <h3 className="px-0.5 font-display text-[10px] uppercase tracking-[0.08em] text-ink-dim">
        Depot as built <span className="normal-case tracking-normal">· {site.site}</span>
      </h3>
      <Verdict site={site} contract={curve.contract_wait_min} />

      <Figure
        title={`Visits on a post within ${curve.contract_wait_min} minutes of the gate`}
        note="Percent of visits, by fleet size. Arrivals after the day's start-up; the mean of the seeds."
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 6, right: 8, bottom: 0, left: -18 }}>
            <CartesianGrid stroke={INK.grid} vertical={false} />
            <XAxis dataKey="fleet" tick={TICK} stroke={INK.base} tickLine={false} />
            <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={TICK} stroke={INK.base} tickLine={false} />
            <Tooltip {...TIP} cursor={{ stroke: INK.base }} labelFormatter={(f) => `${f} cars`} formatter={(v: number) => [`${v}%`, 'Within the wait']} />
            <ReferenceLine y={95} stroke={INK.base} strokeDasharray="4 3" label={{ value: '95% comfortable', position: 'insideBottomLeft', fontSize: 10, fill: INK.axis }} />
            <Line type="linear" dataKey="within" stroke={INK.blue} strokeWidth={2} dot={{ r: 4, fill: INK.blue, stroke: '#111317', strokeWidth: 2 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </Figure>

      <Figure
        title="How long a car waits for a post"
        note="Minutes from the gate to plug-in, by fleet size."
        legend={<Legend items={[{ color: INK.blue, label: 'Median' }, { color: INK.orange, label: '95th percentile' }]} />}
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 6, right: 8, bottom: 0, left: -18 }}>
            <CartesianGrid stroke={INK.grid} vertical={false} />
            <XAxis dataKey="fleet" tick={TICK} stroke={INK.base} tickLine={false} />
            <YAxis tick={TICK} stroke={INK.base} tickLine={false} />
            <Tooltip {...TIP} cursor={{ stroke: INK.base }} labelFormatter={(f) => `${f} cars`} formatter={(v: number, name) => [`${v} min`, name]} />
            <ReferenceLine y={curve.contract_wait_min} stroke={INK.base} strokeDasharray="4 3" label={{ value: `contract ${curve.contract_wait_min} min`, position: 'insideTopLeft', fontSize: 10, fill: INK.axis }} />
            <Line type="linear" dataKey="waitP50" name="Median" stroke={INK.blue} strokeWidth={2} dot={{ r: 4, fill: INK.blue, stroke: '#111317', strokeWidth: 2 }} isAnimationActive={false} />
            <Line type="linear" dataKey="waitP95" name="95th percentile" stroke={INK.orange} strokeWidth={2} dot={{ r: 4, fill: INK.orange, stroke: '#111317', strokeWidth: 2 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </Figure>

      <Figure title="Car visits the depot took in the day" note="Visits in 24 hours, by fleet size. A car comes home more than once a day.">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={points} margin={{ top: 6, right: 8, bottom: 0, left: -10 }}>
            <CartesianGrid stroke={INK.grid} vertical={false} />
            <XAxis dataKey="fleet" tick={TICK} stroke={INK.base} tickLine={false} />
            <YAxis tick={TICK} stroke={INK.base} tickLine={false} />
            <Tooltip {...TIP} cursor={{ fill: 'rgba(255,255,255,0.04)' }} labelFormatter={(f) => `${f} cars`} formatter={(v: number) => [Math.round(v).toLocaleString('en-US'), 'Visits']} />
            <Bar dataKey="visits" fill={INK.blue} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </Figure>

      {level && (
        <Figure
          title={`One day at ${level.fleet} cars, half hour by half hour`}
          note={`Cars, from 6 AM Central. Seed ${numText(level.shape?.seed ?? null)}. The day starts with the whole fleet at the depot, which no real day does.`}
          legend={
            <div className="space-y-1.5">
              <LevelPicker levels={levels} fleet={level.fleet} onPick={setPicked} />
              <Legend items={[{ color: INK.orange, label: 'In line for a post' }, { color: INK.blue, label: 'Charging' }]} />
            </div>
          }
        >
          <DayShape level={level} posts={Number.isFinite(posts) ? posts : null} />
        </Figure>
      )}

      {level && (
        <section className="space-y-2 rounded-lg border border-white/[0.06] bg-canvas-panel p-3">
          <h4 className="text-[12.5px] font-semibold leading-snug text-ink">What the posts were doing while cars waited, at {level.fleet} cars</h4>
          <p className="text-[10.5px] leading-4 text-ink-dim">
            Posts, averaged over the moments when 5 or more cars were in line. Only a charging post is serving a car: the rest is
            hand-over time and repair time, which is where more throughput on the same posts would come from.
          </p>
          <PostsWhileWaiting level={level} />
        </section>
      )}

      <section className="space-y-1.5 rounded-lg border border-white/[0.06] bg-canvas-panel p-3" data-testid="capacity-saturated">
        <h4 className="text-[12.5px] font-semibold leading-snug text-ink">If cars came evenly round the clock</h4>
        <p className="text-[11px] leading-5 text-ink-dim">
          After the start-up, the busiest clock hour of any lab day put{' '}
          <span className="font-mono text-ink">{numText(sat.busiest_clock_hour_after_start_up)}</span> cars on a post. Held for 24 hours
          that is <span className="font-mono text-ink">{numText(sat.times_24_busiest_hour)}</span> visits. No robotaxi day arrives that
          evenly: nobody comes home at 3 AM and everybody wants the evening, so this is a ceiling, not a forecast.
        </p>
      </section>

      <LevelsTable levels={[...levels, ...whatIfs]} />
      <p className="px-0.5 text-[10.5px] leading-4 text-ink-dim">
        Comfortable: at least 95% of visits within the contract wait on every seed. Strained: at least 80%. Broken: any seed
        below 80%. Left short: cars that left below their charge target or with needed service open. Runs:{' '}
        {levels.flatMap((l) => l.run_ids).map((id) => (
          <span key={id} title={id} className="mr-1 font-mono text-ink">{shortRunId(id)}</span>
        ))}
      </p>
    </div>
  );
}

// ── the tab ─────────────────────────────────────────────────────────────────

export function TwinCapacityTab() {
  const { feed } = useResearchFeed();
  const fromFeed = useMemo(() => curveFromFeed(feed), [feed]);
  const curve = fromFeed ?? BUNDLED_CURVE;
  const read = ctTime(curve?.read_at);
  return (
    <div data-testid="capacity-tab" className="flex min-h-0 flex-1 flex-col">
      <div className="mx-auto w-full max-w-3xl space-y-2 px-2 pt-2">
        <Banner />
        <p data-testid="capacity-read" className="px-0.5 pb-1 text-[11px] text-ink-dim">
          {curve
            ? `${curve.days} lab days · ${curve.day} · read ${read ?? 'at an unknown time'} · ${fromFeed ? 'from the research feed' : 'the reading bundled with this app'}`
            : null}
        </p>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto w-full max-w-3xl space-y-6 p-2">
          {curve ? (
            curve.sites.map((s) => <SiteView key={s.site} site={s} curve={curve} />)
          ) : (
            <div data-testid="capacity-empty" className="p-4 text-center">
              <p className="text-xs text-ink">No capacity reading yet.</p>
              <p className="mt-1 text-[10px] text-ink-dim">The research lab puts its capacity curve here.</p>
            </div>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
