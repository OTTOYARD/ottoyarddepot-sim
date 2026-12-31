// The charts beside the yard. They grow with the recorded clock and hold nothing that the clock has not reached: what riders
// ask for, what the depot does about it, and how long each job waits. The strip under the yard holds the whole day.
//
// Chase, 2026-12-30: "I love having whole day recordings of runs to fast-forward through that demonstrates demand, etc. with
// the charts and data available live in the twin if possible."
//
// Every value is the recording's own: cars counted as the engine placed them, each job's wait as the lab's scorer counts it,
// and the chargers' own meters. A chart whose data the file does not carry is not drawn. All charts share one clock, so the
// same hour stands at the same place in each, and a time that is picked in one is marked in all.
import { memo, useId, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { publicText } from "@/lib/publicNames";
import type { RecordedDay } from "@/lib/recordedDay";
import { GROUP, JOB, clockCT, hourCT, jobWords, power, soFar } from "./dayWords";

const W = 1000, LOW = 56, TALL = 88, PAD = 5;
const GRID = "#303030", ASKED = "#ffffff", FLEET = "#aab4c4", SURFACE = "#0A0B0E";
const DOT = 5;                 // px across, one for each job
const REACH = 14;              // px from a dot at which the pointer finds it

/** One value a tick, drawn as a line; `fill` adds a light wash under it. */
interface Curve { key: string; label: string; color: string; at: (k: number) => number | null; say: (k: number) => string; fill?: boolean }
/** The dashed line a chart is measured against. Its words stand on it, unless the chart's own title already says them. */
interface Mark { value: number; words?: string }

const yOf = (v: number, top: number, h = LOW) => h - PAD - (Math.min(v, top) / top) * (h - 2 * PAD);

/** The whole day's line, and the area under it. A tick without a value breaks the line. */
function draw(day: RecordedDay, c: Curve, top: number): { line: string; area: string } {
  const end = day.at[day.ticks - 1] || 1;
  let line = "", area = "", from = "", last = "";
  const close = () => { if (from) area += `L${last} ${LOW - PAD}L${from} ${LOW - PAD}z`; from = ""; };
  for (let k = 0; k < day.ticks; k++) {
    const v = c.at(k);
    if (v === null || !Number.isFinite(v)) { close(); continue; }
    const x = ((day.at[k] / end) * W).toFixed(1), p = `${from ? "L" : "M"}${x} ${yOf(v, top).toFixed(1)}`;
    line += p; area += p; last = x;
    if (!from) from = x;
  }
  close();
  return { line, area };
}

const Lines = memo(function Lines({ day, curves, top }: { day: RecordedDay; curves: Curve[]; top: number }) {
  const shapes = useMemo(() => curves.map((c) => ({ c, ...draw(day, c, top) })), [day, curves, top]);
  return (
    <>
      {shapes.map(({ c, area }) => c.fill && <path key={c.key} d={area} fill={c.color} opacity={0.28} />)}
      {shapes.map(({ c, line }) => <path key={c.key} d={line} fill="none" stroke={c.color} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
    </>
  );
});

/** One dot for each job: a line of no length with a round end, so it stays round at every width. */
const Dots = memo(function Dots({ day, top }: { day: RecordedDay; top: number }) {
  const end = day.at[day.ticks - 1] || 1;
  const d = useMemo(() => {
    const of = ["", ""];
    for (const [sec, kind, min] of day.jobs) of[kind ? 1 : 0] += `M${((sec / end) * W).toFixed(1)} ${yOf(min, top, TALL).toFixed(1)}h.01`;
    return of;
  }, [day, end, top]);
  // the charges stand in front: many a wash starts at once, and would hide them along the base line
  return <>{[1, 0].map((i) => d[i] && <path key={i} d={d[i]} fill="none" stroke={JOB[i].color} strokeWidth={DOT} strokeLinecap="round" opacity={0.85} vectorEffect="non-scaling-stroke" />)}</>;
});

interface Frame { end: number; sec: number; over: number | null; setOver: (sec: number | null) => void }

/** A chart up to the clock: its lines or dots, the part of the day still to come covered, and the line that gives it a measure. */
function Plot({ f, mark, name, children, h = LOW, ends, tip, onPoint }: {
  f: Frame; mark: Mark & { top: number }; name: string; children: ReactNode; h?: number; ends?: { y: number; color: string }[]; tip?: ReactNode;
  onPoint?: (x: number, y: number, box: DOMRect) => void;
}) {
  const now = (f.sec / f.end) * W, y = yOf(mark.value, mark.top, h);
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect(), x = Math.max(0, Math.min(1, (e.clientX - b.left) / Math.max(1, b.width)));
    f.setOver(x * f.end);
    onPoint?.(x * b.width, ((e.clientY - b.top) / Math.max(1, b.height)) * h, b);
  };
  return (
    <div className="relative" role="img" aria-label={name} onPointerMove={point} onPointerDown={point} onPointerLeave={() => f.setOver(null)}>
      <svg viewBox={`0 0 ${W} ${h}`} preserveAspectRatio="none" className="block w-full" style={{ height: h }} aria-hidden>
        {children}
        <rect x={now} y={0} width={Math.max(0, W - now)} height={h} fill={SURFACE} />
        <line x1={0} x2={W} y1={h - PAD} y2={h - PAD} stroke={GRID} vectorEffect="non-scaling-stroke" />
        <line x1={0} x2={W} y1={y} y2={y} stroke="#8b93a1" strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
        <line x1={now} x2={now} y1={0} y2={h} stroke="#fff" strokeOpacity={0.55} vectorEffect="non-scaling-stroke" />
      </svg>
      {mark.words && <span aria-hidden className="pointer-events-none absolute right-0 bg-canvas-raised pl-1 text-[10.5px] leading-3 text-white" style={y > 16 ? { top: y - 13 } : { top: y + 2 }}>{mark.words}</span>}
      {ends?.map((d) => (
        <span key={d.color} aria-hidden className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-canvas-raised" style={{ left: `${now / 10}%`, top: d.y, background: d.color }} />
      ))}
      {f.over !== null && <div aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-white" style={{ left: `${(f.over / f.end) * 100}%` }} />}
      {tip}
    </div>
  );
}

function Key({ color, label, value, dot }: { color: string; label: string; value?: string; dot?: boolean }) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <i aria-hidden className={`shrink-0 self-center ${dot ? "h-1.5 w-1.5 rounded-full" : "h-0.5 w-3"}`} style={{ background: color }} />
      <span>{label}</span>
      {value !== undefined && <span className="font-mono text-[13px] tabular-nums">{value}</span>}
    </span>
  );
}

/** Lines on one scale, with what each of them says at the clock, or at the time under the pointer. */
function LineChart({ day, f, k, curves, mark, top }: { day: RecordedDay; f: Frame; k: number; curves: Curve[]; mark: Mark; top: number }) {
  const at = day.tickAt(f.sec);
  const ends = curves.flatMap((c) => { const v = c.at(at); return v === null || !Number.isFinite(v) ? [] : [{ y: yOf(v, top), color: c.color }]; });
  return (
    <div>
      <p className="m-0 flex flex-wrap items-baseline justify-between gap-x-3 text-[11.5px] leading-[18px] text-white">
        {curves.map((c) => <Key key={c.key} color={c.color} label={c.label} value={c.say(k)} />)}
      </p>
      <Plot f={f} mark={{ ...mark, top }} ends={ends} name={`${curves.map((c) => c.label).join(", ")}, up to the clock`}><Lines day={day} curves={curves} top={top} /></Plot>
    </div>
  );
}

/** Each job at the minute it began, as high as the minutes it had waited. The line is the standard: at least 95 of 100 jobs start within 30 minutes. */
function WaitChart({ day, f }: { day: RecordedDay; f: Frame }) {
  const top = useMemo(() => Math.max(40, Math.ceil(Math.max(0, ...day.jobs.map((j) => j[2])) / 10) * 10), [day]);
  const [near, setNear] = useState<number | null>(null);
  const find = (x: number, y: number, box: DOMRect) => {
    let best = REACH, hit: number | null = null;
    for (let i = 0, n = day.jobsBy(f.sec); i < n; i++) {
      const [sec, , min] = day.jobs[i], d = Math.hypot((sec / f.end) * box.width - x, yOf(min, top, TALL) - y);
      if (d < best) { best = d; hit = i; }
    }
    setNear(hit);
  };
  const job = f.over !== null && near !== null ? day.jobs[near] : undefined;
  const left = job ? (job[0] / f.end) * 100 : 0, car = job && day.file.cars[job[3]];
  return (
    <div>
      <p className="m-0 flex flex-wrap items-baseline gap-x-3 text-[11.5px] leading-[18px] text-white">
        <span className="mr-auto">Wait of each job</span>
        {JOB.map((j) => <Key key={j.label} color={j.color} label={j.label} dot />)}
      </p>
      <Plot f={f} h={TALL} mark={{ value: 30, words: "30 min", top }} name="The wait of each job that began, up to the clock" onPoint={find}
        tip={job && (
          <>
            <span aria-hidden className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white" style={{ left: `${left}%`, top: yOf(job[2], top, TALL), background: JOB[job[1] ? 1 : 0].color }} />
            <div role="tooltip" className="pointer-events-none absolute bottom-full z-20 mb-1 whitespace-nowrap rounded border border-white/15 bg-canvas-elev px-2 py-1 text-[11px] leading-4 text-white shadow-lg"
              style={left > 50 ? { right: `${100 - left}%` } : { left: `${left}%` }}>
              <b className="font-semibold">{jobWords(job)}</b>
              <div>sim {clockCT(day.startMs + job[0] * 1000)}{car && ` · ${publicText([car[2], car[3]].filter(Boolean).join(" "))}`}</div>
            </div>
          </>
        )}>
        <Dots day={day} top={top} />
      </Plot>
    </div>
  );
}

export function DayCharts({ day, sec }: { day: RecordedDay; sec: number }) {
  const [over, setOver] = useState<number | null>(null);
  const head = useId(), end = day.at[day.ticks - 1] || 1;
  const f: Frame = { end, sec, over: over === null ? null : Math.min(over, sec), setOver };   // never past the clock
  const k = day.tickAt(f.over ?? sec);
  const posts = useMemo(() => day.file.layout.stalls.filter((s) => s.type === "dcfc").length, [day]);
  // the curves are made once a day, so the paths are too: a tick only moves the cover
  const riders = useMemo<Curve[]>(() => {
    const out: Curve = { key: "out", label: "Cars out", color: FLEET, at: (i) => day.count(i, "out"), say: (i) => `${day.count(i, "out")} of ${day.fleet}`, fill: true };
    return day.asked.some((n) => n >= 0) ? [{ key: "asked", label: "Riders ask for", color: ASKED, at: (i) => day.riders(i), say: (i) => (day.riders(i) === null ? "not read" : `${day.riders(i)} cars`) }, out] : [out];
  }, [day]);
  const most = useMemo(() => day.mostCars, [day]);
  const depot = useMemo<Curve[]>(() => [
    { key: "charging", label: "Fast chargers in use", color: GROUP.charging.color, at: (i) => day.count(i, "charging"), say: (i) => `${day.count(i, "charging")} of ${posts}`, fill: true },
    { key: "waiting", label: "Cars that wait", color: GROUP.waiting.color, at: (i) => day.count(i, "waiting"), say: (i) => String(day.count(i, "waiting")) },
  ], [day, posts]);
  const kw = useMemo<Curve[]>(() => [{ key: "kw", label: "Power of all chargers", color: GROUP.charging.color, at: (i) => day.kwAt(i), say: (i) => power(day.kwAt(i)), fill: true }], [day]);
  const battery = useMemo<Curve[]>(() => [
    { key: "battery", label: "Average battery of the fleet", color: FLEET, at: (i) => day.battery[i], say: (i) => (Number.isFinite(day.battery[i]) ? `${Math.round(day.battery[i])}%` : "not read"), fill: true },
  ], [day]);
  const tops = useMemo(() => {
    let cars = posts;
    for (let i = 0; i < day.ticks; i++) cars = Math.max(cars, day.count(i, "waiting"), day.count(i, "charging"));
    return { cars: Math.max(1, cars) * 1.06, kw: Math.max(500, Math.ceil(Math.max(0, ...(day.file.kw ?? [])) / 500) * 500) };
  }, [day, posts]);
  const hours = useMemo(() => Array.from({ length: Math.floor(end / 21600) + 1 }, (_, i) => ({ x: ((i * 21600) / end) * 100, words: hourCT(day.startMs + i * 21600000) })), [day, end]);
  const tiles = soFar(day.soFar(f.over ?? sec));
  return (
    <section aria-labelledby={head} className="flex flex-col gap-2.5" data-testid="day-charts">
      <h2 id={head} className="m-0 flex items-baseline justify-between gap-2 text-[12px] font-semibold leading-4 text-white">
        <span>The day so far, from {hourCT(day.startMs)}</span>
        <span className="font-mono text-[11px] font-normal">{f.over === null ? "to" : "to the time you picked,"} {clockCT(day.startMs + (f.over ?? sec) * 1000)}</span>
      </h2>
      {day.jobs.length > 0 && (
        <dl aria-label="Results so far" className="m-0 grid grid-cols-2 gap-x-3 gap-y-1">
          {tiles.map((t) => (
            <div key={t.label} className="flex min-w-0 flex-col-reverse">
              <dt className="text-[11px] leading-[14px] text-white">{t.label}</dt>
              <dd className="m-0 font-mono text-[17px] font-semibold leading-5 tabular-nums text-white">{t.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <LineChart day={day} f={f} k={k} curves={riders} mark={{ value: day.fleet, words: most > day.fleet ? "the whole fleet" : undefined }} top={most * 1.04} />
      {day.jobs.length > 0 && <WaitChart day={day} f={f} />}
      <LineChart day={day} f={f} k={k} curves={depot} mark={{ value: posts }} top={tops.cars} />
      {!!day.file.kw?.length && <LineChart day={day} f={f} k={k} curves={kw} mark={{ value: tops.kw, words: power(tops.kw) }} top={tops.kw} />}
      <LineChart day={day} f={f} k={k} curves={battery} mark={{ value: 100, words: "100%" }} top={100} />
      <div aria-hidden className="relative -mt-1.5 h-4 text-[10.5px] leading-4 text-white">
        {hours.map((h) => (
          <span key={h.x} className="absolute whitespace-nowrap" style={{ left: `${h.x}%`, transform: `translateX(${h.x < 2 ? 0 : h.x > 97 ? -100 : -50}%)` }}>{h.words}</span>
        ))}
      </div>
    </section>
  );
}
