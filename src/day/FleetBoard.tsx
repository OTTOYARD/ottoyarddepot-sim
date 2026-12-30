// The whole fleet on one board: one mark for each car, in the group of what it does now, emptiest battery first. The yard
// draws only the cars at the depot, about one in five of a large fleet. This is where the rest of them are.
import { memo, useMemo, useState, type PointerEvent } from "react";
import { publicText } from "@/lib/publicNames";
import type { CarGroup, RecordedDay } from "@/lib/recordedDay";
import { BOARD_ORDER, GROUP } from "./dayWords";

const W = 320, PITCH = 5, BAR = 4, H = 13, GAP = 3;
const PER_ROW = Math.floor(W / PITCH);

function GroupMarks({ day, tick, cars, color, name }: { day: RecordedDay; tick: number; cars: number[]; color: string; name: string }) {
  const [over, setOver] = useState<number | null>(null);
  const rows = Math.max(1, Math.ceil(cars.length / PER_ROW)), h = rows * (H + GAP) - GAP;
  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - b.left) / b.width) * W, y = ((e.clientY - b.top) / b.height) * h;
    const i = Math.floor(y / (H + GAP)) * PER_ROW + Math.floor(x / PITCH);
    setOver(x >= 0 && x < PER_ROW * PITCH && i >= 0 && i < cars.length ? i : null);
  };
  const car = over !== null ? cars[over] : undefined;
  const c = car !== undefined ? day.file.cars[car] : undefined;
  const battery = car !== undefined ? day.batteryAt(tick, car) : null;
  // one path for the batteries and one for the empty part above them: 600 cars are 2 elements, not 1,200
  const [full, rest] = useMemo(() => {
    let f = "", r = "";
    cars.forEach((id, i) => {
      const x = (i % PER_ROW) * PITCH, y = Math.floor(i / PER_ROW) * (H + GAP), s = day.batteryAt(tick, id) ?? 0, up = Math.max(1, (H * s) / 100);
      f += `M${x} ${(y + H - up).toFixed(1)}h${BAR}v${up.toFixed(1)}h-${BAR}z`;
      if (up < H) r += `M${x} ${y}h${BAR}v${(H - up).toFixed(1)}h-${BAR}z`;
    });
    return [f, r];
  }, [day, tick, cars]);
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${h}`} className="block w-full" role="img" aria-label={`${name}: ${cars.length} cars, one mark each`}
        onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setOver(null)}>
        <path d={rest} fill={color} opacity={0.22} />
        <path d={full} fill={color} />
        {over !== null && (
          <rect x={(over % PER_ROW) * PITCH - 0.75} y={Math.floor(over / PER_ROW) * (H + GAP) - 0.75} width={BAR + 1.5} height={H + 1.5} fill="none" stroke="#fff" strokeWidth={1} />
        )}
      </svg>
      {c && over !== null && (
        <div role="tooltip" className="pointer-events-none absolute z-10 whitespace-nowrap rounded border border-white/15 bg-canvas-elev px-2 py-1 text-[11px] leading-4 text-white shadow-lg"
          style={{ top: `calc(${((Math.floor(over / PER_ROW) + 1) * (H + GAP) * 100) / h}% + 2px)`, ...((over % PER_ROW) * PITCH > W / 2 ? { right: 0 } : { left: 0 }) }}>
          {publicText([c[2], c[3]].filter(Boolean).join(" "))} · {battery === null ? "battery not known" : `${battery}% battery`}
        </div>
      )}
    </div>
  );
}

export const FleetBoard = memo(function FleetBoard({ day, tick }: { day: RecordedDay; tick: number }) {
  const groups = useMemo(() => {
    const g = Object.fromEntries(BOARD_ORDER.map((k) => [k, [] as number[]])) as Record<CarGroup, number[]>;
    for (let i = 0; i < day.fleet; i++) g[day.groupAt(tick, i)].push(i);
    for (const k of BOARD_ORDER) g[k].sort((a, b) => (day.batteryAt(tick, a) ?? 0) - (day.batteryAt(tick, b) ?? 0) || a - b);
    return g;
  }, [day, tick]);
  const asked = day.asked[tick];
  return (
    <div className="flex flex-col gap-2.5">
      {BOARD_ORDER.map((k) => (
        <section key={k} aria-label={GROUP[k].label}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-[12px] leading-4 text-white" title={GROUP[k].hint}>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="h-2.5 w-1 shrink-0 rounded-[1px]" style={{ background: GROUP[k].color }} />
              {GROUP[k].label}
              {k === "out" && asked >= 0 && <span>(riders ask for {Math.min(asked, day.fleet)})</span>}
            </span>
            <span className="font-mono text-[13px] tabular-nums">{groups[k].length}</span>
          </div>
          {groups[k].length > 0 && <GroupMarks day={day} tick={tick} cars={groups[k]} color={GROUP[k].color} name={GROUP[k].label} />}
        </section>
      ))}
    </div>
  );
});
