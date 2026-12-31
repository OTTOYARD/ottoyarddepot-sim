// ============================================================================
// DayPage: one whole recorded day at the depot, with several hundred cars, in the twin's own yard (/day.html).
//
// Chase, 2026-12-29: "could we integrate that many vehicles into the actual simulation so that we can visually see
// hundreds of vehicles theoretically integrated into OTTO-Q and able to recall and return with little to no [wait] at any
// given time?" The lab plays such a day on the twin's engine, copied privately, and records what the cockpit would read
// (otto-q-core lab/research/p4_max_throughput/record_day.py). This page plays the recording: the yard's own scene and
// motion driver, as view.html uses them; charts that grow with the recorded clock (Chase, 2026-12-30: "with the charts and
// data available live in the twin"); a board with one mark for each car of the fleet; and the 24 hours on a strip.
//
// RECORDED, NOT LIVE. The banner stands above everything at every size and scroll position, and nothing here asks the
// live twin for anything: its only request for data is the day's own file. No control starts, stops or changes a run. What the page
// cannot show it says: a car the yard has no place for is counted, and a car away from the depot has no invented place.
// ============================================================================
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { ExternalLink, FlaskConical, Maximize2, Minimize2, Pause, Play, RotateCcw } from "lucide-react";
import { SceneErrorBoundary } from "@/components/canvas/SceneErrorBoundary";
import { twinMotionDriver } from "@/engine/TwinMotionDriver";
import { useTwinSceneBridge } from "@/hooks/useTwinSceneBridge";
import type { RecordedDay } from "@/lib/recordedDay";
import { useVehicleStore } from "@/store/vehicleStore";
import { VIEWER_CAM_IDS, type ViewerCamId } from "@/viewer/protocol";
import { VIEWER_CAMS } from "@/viewer/viewerCams";
import { hasWebGL } from "@/viewer/webgl";
import { DayCharts } from "./DayCharts";
import { DayStrip } from "./DayStrip";
import { FleetBoard } from "./FleetBoard";
import { WHY_HEAD, clockCT, count, howMade, results, whyHome, yardWords } from "./dayWords";
import { DAYS, dayFromSearch, type DayEntry } from "./days";
import { DAY_MODES, useDayFile, useDayPlayer, type DayMode, type DayPlayer } from "./useDayPlayer";

const DepotScene3D = lazy(() => import("@/components/canvas/DepotScene3D"));

const BTN = "inline-flex h-8 min-w-8 items-center justify-center rounded border border-white/15 bg-canvas-elev/80 px-2 font-mono text-[11px] text-white transition-colors hover:border-white/40 focus-visible:outline focus-visible:outline-1 focus-visible:outline-white [@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:min-w-10";
const ON = "!border-brand-red !bg-brand-red/85";
const MODE: Record<string, { label: string; title: string }> = {
  1: { label: "1x", title: "1 sim-minute takes 1 minute" },
  3: { label: "3x", title: "3 sim-minutes take 1 minute" },
  8: { label: "8x", title: "8 sim-minutes take 1 minute" },
  lapse: { label: "Time lapse", title: "The 24 hours in less than 3 minutes. Each step is 5 sim-minutes." },
};

/** The page of a recorded day that this browser opened, or the first one. */
const chosen = () => {
  const asked = dayFromSearch(window.location.search);
  return DAYS.find((d) => d.name === asked) ?? (asked ? null : DAYS[0] ?? null);
};

function Banner({ words, day }: { words: string | null; day: RecordedDay | null }) {
  return (
    <div role="note" data-testid="day-banner"
      className="sticky top-0 z-30 flex items-center gap-2 border-b border-dashed border-amber-300/50 bg-[#1d190d] px-3 py-1.5 text-[12px] leading-5 text-white lg:col-span-2">
      <FlaskConical size={14} aria-hidden className="shrink-0 text-amber-300" />
      <p className="min-w-0 flex-1">
        <b className="font-semibold text-amber-200">Recorded lab day. Simulated. Not live.</b>
        {words && <span className="ml-2">{words}.</span>}
        {day && <span className="ml-2 font-mono text-[11px]">run {day.file.run.slice(0, 8)} · seed {day.file.seed}</span>}
      </p>
      <a href="/" className="inline-flex shrink-0 items-center gap-1 text-[11px] text-white underline-offset-2 hover:underline">
        OTTO-TWIN <ExternalLink aria-hidden size={10} />
      </a>
    </div>
  );
}

/** The recorded days of this site, when there is more than one. */
function Days({ on, pick }: { on: DayEntry | null; pick: (d: DayEntry) => void }) {
  if (DAYS.length < 2) return null;
  return (
    <div role="group" aria-label="Recorded days" className="flex flex-wrap gap-1">
      {DAYS.map((d) => (
        <button key={d.name} type="button" aria-pressed={on === d} className={`${BTN} ${on === d ? ON : ""}`} onClick={() => pick(d)}>{d.words}</button>
      ))}
    </div>
  );
}

function Yard({ day, tick, playing, visible }: { day: RecordedDay | null; tick: number; playing: boolean; visible: boolean }) {
  const [cam, setCam] = useState<ViewerCamId>("se");
  const [shot, setShot] = useState(1);
  const [spin, setSpin] = useState(false);
  const [webgl] = useState(hasWebGL);
  const viewer = useMemo(
    () => ({ framing: { ...VIEWER_CAMS[cam], n: shot }, spin, paused: !visible, onInteract: () => setSpin(false) }),
    [cam, shot, spin, visible],
  );
  return (
    <section aria-label="The yard" className="relative h-[52dvh] min-h-[280px] overflow-hidden bg-canvas-base lg:h-auto lg:min-h-0">
      {webgl ? (
        <SceneErrorBoundary onReturnTo2D={() => window.location.reload()} actionLabel="Reload the page">
          <Suspense fallback={<p className="absolute inset-0 flex items-center justify-center text-[12px] text-white">The depot loads…</p>}>
            <DepotScene3D chrome="viewer" viewer={viewer} />
          </Suspense>
        </SceneErrorBoundary>
      ) : (
        <p role="alert" className="absolute inset-0 flex items-center justify-center p-6 text-center text-[12px] text-white">
          This browser cannot draw the 3D depot. The board and the strip still show the day.
        </p>
      )}
      {day && <YardWords day={day} tick={tick} playing={playing} drawn={webgl} />}
      <div role="group" aria-label="Camera" className="absolute bottom-2 left-2 right-2 flex flex-wrap items-center gap-1">
        {VIEWER_CAM_IDS.map((id) => (
          <button key={id} type="button" title={VIEWER_CAMS[id].hint} aria-pressed={cam === id} className={`${BTN} ${cam === id ? ON : ""}`}
            onClick={() => { setCam(id); setShot((n) => n + 1); }}>{VIEWER_CAMS[id].label}</button>
        ))}
        <button type="button" aria-pressed={spin} title={spin ? "Stop the spin" : "Turn the view slowly"} className={`${BTN} ${spin ? "!border-white/60" : ""}`}
          onClick={() => setSpin((s) => !s)}>Spin</button>
        <FullScreen />
      </div>
    </section>
  );
}

/** The cars at the depot now, and how many of them the yard draws when it cannot draw all. */
function YardWords({ day, tick, playing, drawn }: { day: RecordedDay; tick: number; playing: boolean; drawn: boolean }) {
  const here = useMemo(() => {
    const ids = new Set<string>();
    for (let i = 0; i < day.fleet; i++) if (!["out", "home"].includes(day.groupAt(tick, i))) ids.add(day.carId(i));
    return ids;
  }, [day, tick]);
  // the yard also draws a car on its way out, which has left the depot: only the cars at the depot count here
  const seen = useVehicleStore((s) => s.vehicles.reduce((n, v) => n + (here.has(v.id) ? 1 : 0), 0));
  return (
    <p data-testid="yard-words" className="pointer-events-none absolute left-2 top-2 max-w-[calc(100%-1rem)] rounded border border-white/10 bg-black/65 px-2 py-1 text-[11px] leading-4 text-white">
      {yardWords(here.size, drawn ? seen : here.size)}{!playing && " · Paused"}
    </p>
  );
}

function FullScreen() {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  if (!document.fullscreenEnabled) return null;
  const words = full ? "Leave full screen" : "Enter full screen";
  return (
    <button type="button" title={words} aria-label={words} className={`${BTN} ml-auto`}
      onClick={() => { void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined); }}>
      {full ? <Minimize2 aria-hidden size={13} /> : <Maximize2 aria-hidden size={13} />}
    </button>
  );
}

function Controls({ day, player }: { day: RecordedDay; player: DayPlayer }) {
  const { playing, ended, mode, sec } = player;
  const words = playing ? "Pause" : ended ? "Play the day again" : "Play";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <button type="button" onClick={player.toggle} title={words} aria-label={words} className={`${BTN} !h-9 !min-w-9`}>
        {playing ? <Pause aria-hidden size={15} /> : ended ? <RotateCcw aria-hidden size={15} /> : <Play aria-hidden size={15} />}
      </button>
      <span role="timer" aria-label="Time of the recorded day" className="min-w-[10.5ch] font-mono text-[20px] font-semibold leading-none tabular-nums text-white">
        <span className="mr-1.5 text-[11px] font-normal">sim</span>{clockCT(day.startMs + sec * 1000)}
      </span>
      <div role="group" aria-label="Speed" className="ml-auto flex gap-1">
        {DAY_MODES.map((m: DayMode) => (
          <button key={m} type="button" title={MODE[m].title} aria-pressed={mode === m} className={`${BTN} ${mode === m ? ON : ""}`} onClick={() => player.setMode(m)}>
            {MODE[m].label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Results({ day }: { day: RecordedDay }) {
  return (
    <section aria-labelledby="whole-day">
      <h2 id="whole-day" className="mb-1 text-[12px] font-semibold leading-4 text-white">The whole day</h2>
      <dl aria-label="Results of the day" className="m-0 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3 xl:grid-cols-6">
        {results(day.file.score, day.fleet).map((r) => (
          <div key={r.label} className="flex min-w-0 flex-col">
            <dt className="text-[11px] leading-4 text-white">{r.label}</dt>
            <dd className="m-0">
              <span className="block font-mono text-[18px] font-semibold leading-6 tabular-nums text-white">{r.value}</span>
              <span className="block text-[11px] leading-4 text-white">{r.of}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function WhyHome({ day }: { day: RecordedDay }) {
  const why = useMemo(() => whyHome(day.file.score.why), [day]);
  return (
    <table className="w-full border-collapse text-left text-[11.5px] leading-4 text-white">
      <caption className="mb-1 text-left text-[12px] font-semibold">Why the cars came home, 24 hours</caption>
      <thead>
        <tr className="align-bottom"><th className="py-1 font-normal">Main reason</th><th className="px-2 py-1 text-right font-normal">Visits</th><th className="py-1 text-right font-normal">Battery at the call</th></tr>
      </thead>
      {(["charge", "service"] as const).map((main) => why[main].length > 0 && (
        <tbody key={main}>
          <tr><th scope="rowgroup" colSpan={3} className="border-t border-white/15 pb-0.5 pt-1.5 font-semibold">{WHY_HEAD[main]}</th></tr>
          {why[main].map((r) => (
            <tr key={r.label} className="align-top">
              <td className="py-0.5">{r.label}</td>
              <td className="px-2 py-0.5 text-right font-mono tabular-nums">{count(r.visits)}</td>
              <td className="py-0.5 text-right font-mono tabular-nums">{r.battery === null ? "not read" : `${r.battery}%`}</td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

function HowMade({ day }: { day: RecordedDay }) {
  return (
    <section aria-label="How the lab made this day" className="text-[11.5px] leading-[1.45] text-white">
      <h2 className="mb-1 text-[12px] font-semibold">How the lab made this day</h2>
      <ul className="m-0 list-disc space-y-0.5 pl-4">
        {howMade(day.file).map((s) => <li key={s}>{s}</li>)}
      </ul>
    </section>
  );
}

export default function DayPage() {
  const [entry, setEntry] = useState(chosen);
  const pick = useCallback((d: DayEntry) => {
    setEntry(d);
    try { window.history.replaceState(null, "", `?day=${encodeURIComponent(d.name)}`); } catch { /* a frame that keeps its address: the day changes all the same */ }
  }, []);
  const { day, error } = useDayFile(entry?.name ?? null);
  const [visible, setVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const on = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  const player = useDayPlayer(day, visible);
  // several hundred cars change places in chains: here each one waits for the stall that the recording gives it
  useEffect(() => {
    twinMotionDriver.waitForOwnStall(true);
    return () => twinMotionDriver.waitForOwnStall(false);
  }, []);
  // the recording's own layout, and never the live twin's: with no day there is nothing to draw, so nothing is asked
  useTwinSceneBridge(useCallback(() => (day ? Promise.resolve(day.file.layout) : new Promise<null>(() => undefined)), [day]));

  // the space bar plays and holds the day, unless a control has the focus and takes it
  const { toggle } = player;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== " " || (e.target instanceof HTMLElement && e.target !== document.body && !e.target.closest("[role=slider]"))) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [toggle]);

  const wrong = entry ? error : DAYS.length ? "This page has no recorded day with that name." : "This site has no recorded day yet.";
  return (
    <main className="min-h-dvh bg-canvas-raised font-ui text-white lg:grid lg:h-dvh lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px] lg:grid-rows-[auto_minmax(0,1fr)_auto] lg:overflow-hidden">
      <Banner words={entry?.words ?? null} day={day} />
      <Yard day={day} tick={player.tick} playing={player.playing} visible={visible} />
      <div className="flex flex-col gap-3 border-t border-white/10 p-3 lg:col-start-1 lg:row-start-3">
        <Days on={entry} pick={pick} />
        {day ? (
          <>
            <Controls day={day} player={player} />
            <DayStrip day={day} sec={player.sec} onSeek={player.seek} />
            <Results day={day} />
          </>
        ) : (
          <p role={wrong ? "alert" : "status"} className="text-[12px] text-white">{wrong ?? "The recorded day loads…"}</p>
        )}
      </div>
      {day && (
        <aside aria-label="The day up to the clock, and every car of the fleet" className="flex flex-col gap-4 border-white/10 p-3 max-lg:border-t lg:col-start-2 lg:row-span-2 lg:row-start-2 lg:overflow-y-auto lg:border-l">
          <DayCharts day={day} sec={player.sec} />
          <FleetBoard day={day} tick={player.tick} />
          <WhyHome day={day} />
          <HowMade day={day} />
        </aside>
      )}
    </main>
  );
}
