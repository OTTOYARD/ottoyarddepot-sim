// The 24 hours at a glance, and the way to move through them: the cars out on the road against the cars riders ask for, and
// what the cars at the depot do. Two charts, each with its own scale, on one clock. Drag anywhere to go to that time.
import { memo, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { RecordedDay } from "@/lib/recordedDay";
import { DEPOT_STACK, GROUP, SAYS, cars, clockCT, hourCT } from "./dayWords";

const W = 1000, TOP = 40, MID = 12, LOW = 76, H = TOP + MID + LOW;
const GRID = "#303030", ASKED = "#ffffff";

interface Shapes { out: string; asked: string; stack: { d: string; color: string }[]; most: number; end: number }

/** One area from two edges over the ticks of the day. */
function shapes(day: RecordedDay): Shapes {
  const T = day.ticks, end = day.at[T - 1] || 1, x = (k: number) => ((day.at[k] / end) * W).toFixed(1);
  let most = 1;
  for (let k = 0; k < T; k++) most = Math.max(most, day.onSite(k));
  const area = (lo: (k: number) => number, hi: (k: number) => number) => {
    let up = "", back = "";
    for (let k = 0; k < T; k++) { up += `${k ? "L" : "M"}${x(k)} ${hi(k).toFixed(1)}`; back = `L${x(k)} ${lo(k).toFixed(1)}${back}`; }
    return `${up}${back}z`;
  };
  const yOut = (n: number) => TOP - (n / day.fleet) * TOP;
  let asked = "";
  for (let k = 0; k < T; k++) if (day.asked[k] >= 0) asked += `${asked && day.asked[k - 1] >= 0 ? "L" : "M"}${x(k)} ${yOut(Math.min(day.asked[k], day.fleet)).toFixed(1)}`;
  const base = new Float64Array(T);
  const stack = DEPOT_STACK.map((g) => {
    const lo = Float64Array.from(base);
    for (let k = 0; k < T; k++) base[k] += day.count(k, g);
    const hi = Float64Array.from(base), y = (n: number) => H - (n / most) * LOW;
    return { d: area((k) => y(lo[k]), (k) => y(hi[k])), color: GROUP[g].color };
  });
  return { out: area(() => TOP, (k) => yOut(day.count(k, "out"))), asked, stack, most, end };
}

const Curves = memo(function Curves({ s }: { s: Shapes }) {
  return (
    <>
      <path d={s.out} fill={GROUP.out.color} />
      {s.asked && <path d={s.asked} fill="none" stroke={ASKED} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
      <line x1={0} x2={W} y1={TOP} y2={TOP} stroke={GRID} vectorEffect="non-scaling-stroke" />
      {s.stack.map((a) => <path key={a.color} d={a.d} fill={a.color} stroke="#0A0B0E" strokeWidth={0.75} vectorEffect="non-scaling-stroke" />)}
      <line x1={0} x2={W} y1={H} y2={H} stroke={GRID} vectorEffect="non-scaling-stroke" />
    </>
  );
});

export function DayStrip({ day, sec, onSeek }: { day: RecordedDay; sec: number; onSeek: (sec: number) => void }) {
  const s = useMemo(() => shapes(day), [day]);
  const [over, setOver] = useState<number | null>(null);        // seconds under the pointer
  const drag = useRef(false);
  const secAt = (e: PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - b.left) / Math.max(1, b.width))) * s.end;
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -300, ArrowRight: 300, PageDown: -3600, PageUp: 3600 }[e.key];
    const to = e.key === "Home" ? 0 : e.key === "End" ? s.end : step ? sec + step : null;
    if (to === null) return;
    e.preventDefault();
    onSeek(Math.max(0, Math.min(s.end, to)));
  };
  const hours = useMemo(() => {
    const out: { x: number; words: string }[] = [];
    for (let t = 0; t <= s.end; t += 10800) out.push({ x: (t / s.end) * 100, words: hourCT(day.startMs + t * 1000) });
    return out;
  }, [day, s.end]);
  const tip = over === null ? null : day.tickAt(over);
  const words = (k: number) => {
    const asked = day.asked[k];
    return [
      `${day.count(k, "out")} ${SAYS.out}${asked >= 0 ? `, riders ask for ${Math.min(asked, day.fleet)}` : ""}`,
      `${day.count(k, "home")} ${SAYS.home}`,
      ...[...DEPOT_STACK].reverse().map((g) => `${day.count(k, g)} ${SAYS[g]}`),
    ];
  };
  return (
    <div className="select-none">
      <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[11px] leading-4 text-white">
        <span className="inline-flex items-center gap-1.5"><i aria-hidden className="h-2 w-2 rounded-[1px]" style={{ background: GROUP.out.color }} />Out on the road, of {cars(day.fleet)}</span>
        {s.asked && <span className="inline-flex items-center gap-1.5"><i aria-hidden className="h-0.5 w-3" style={{ background: ASKED }} />Cars that riders ask for</span>}
        <span aria-hidden className="hidden sm:inline">|</span>
        <span>At the depot, {s.most} at most:</span>
        {DEPOT_STACK.map((g) => (
          <span key={g} className="inline-flex items-center gap-1.5"><i aria-hidden className="h-2 w-2 rounded-[1px]" style={{ background: GROUP[g].color }} />{GROUP[g].label}</span>
        ))}
      </div>
      <div className="relative cursor-pointer touch-none outline-none focus-visible:ring-1 focus-visible:ring-white" tabIndex={0} role="slider"
        aria-label="Time of the recorded day" aria-valuemin={0} aria-valuemax={Math.round(s.end)} aria-valuenow={Math.round(sec)} aria-valuetext={`sim ${clockCT(day.startMs + sec * 1000)}`}
        onKeyDown={key}
        onPointerDown={(e) => { drag.current = true; e.currentTarget.setPointerCapture?.(e.pointerId); const t = secAt(e); setOver(t); onSeek(t); }}
        onPointerMove={(e) => { const t = secAt(e); setOver(t); if (drag.current) onSeek(t); }}
        onPointerUp={() => { drag.current = false; }} onPointerCancel={() => { drag.current = false; setOver(null); }}
        onPointerLeave={() => { if (!drag.current) setOver(null); }}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-[104px] w-full" aria-hidden><Curves s={s} /></svg>
        <div aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white" style={{ left: `${(sec / s.end) * 100}%` }}>
          <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-white" />
        </div>
        {tip !== null && over !== null && (
          <>
            <div aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-white/60" style={{ left: `${(over / s.end) * 100}%` }} />
            <div role="tooltip" className="pointer-events-none absolute bottom-full z-20 mb-1 whitespace-nowrap rounded border border-white/15 bg-canvas-elev px-2 py-1.5 text-[11px] leading-4 text-white shadow-lg"
              style={over / s.end > 0.5 ? { right: `${100 - (over / s.end) * 100}%` } : { left: `${(over / s.end) * 100}%` }}>
              <b className="font-semibold">sim {clockCT(day.clockMs(tip))}</b>
              {words(tip).map((w) => <div key={w}>{w}</div>)}
            </div>
          </>
        )}
      </div>
      <div aria-hidden className="relative mt-0.5 h-4 text-[10.5px] leading-4 text-white">
        {hours.map((h) => (
          <span key={h.x} className="absolute whitespace-nowrap" style={{ left: `${h.x}%`, transform: `translateX(${h.x < 2 ? 0 : h.x > 97 ? -100 : -50}%)` }}>{h.words}</span>
        ))}
      </div>
    </div>
  );
}
