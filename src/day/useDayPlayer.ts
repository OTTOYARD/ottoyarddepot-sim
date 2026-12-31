// ============================================================================
// useDayPlayer: the clock of the recorded-day page. It reads one file and hands the yard one snapshot after another.
//
//   1x, 3x, 8x   the recorded clock runs at that speed, and the yard's own motion driver drives the cars between ticks.
//                8x is the fastest the twin itself plays (MAX_VIEW_MULT): faster, a car cannot reach its stall in time.
//   lapse        5 sim-minutes every half second. No car can be drawn on its way at that speed, so each step is a new
//                showing: the yard places every car where the recording has it, and draws no drive that it did not see.
//
// A jump in time is a new showing for the same reason. Nothing here asks the twin for anything: the only request is the
// day's own file, from this site.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from "react";
import { useTwinStore } from "@/store/twinStore";
import { readDay, type RecordedDay } from "@/lib/recordedDay";

export type DayMode = 1 | 3 | 8 | "lapse";
export const DAY_MODES: readonly DayMode[] = [1, 3, 8, "lapse"];

/** Where a day stands before its own first tick is shown. */
const START: { day: RecordedDay | null; tick: number; sec: number } = { day: null, tick: 0, sec: 0 };
const CLOCK_MS = 200;       // how often the clock on screen moves
const PUSH_MS = 1500;       // the yard reads a live twin this often, so a recorded one says its clock as often
export const LAPSE_MS = 500;
export const LAPSE_SIM_S = 300;

/** The day's file, or what is wrong with it. */
export function useDayFile(name: string | null): { day: RecordedDay | null; error: string | null } {
  const [got, setGot] = useState<{ name: string | null; day: RecordedDay | null; error: string | null }>({ name: null, day: null, error: null });
  useEffect(() => {
    if (!name) return;
    const stop = new AbortController();
    fetch(`/days/${encodeURIComponent(name)}.json`, { signal: stop.signal })
      .then(async (r) => {
        // hosting answers an unknown path with the app's own page, so a day that is not there arrives as text, not as a 404
        if (!r.ok || !/json/.test(r.headers.get("content-type") ?? "")) throw new Error("The recorded day is not on this site.");
        return readDay(await r.json());
      })
      .then((day) => setGot({ name, day, error: null }))
      .catch((e: unknown) => { if (!stop.signal.aborted) setGot({ name, day: null, error: e instanceof Error ? e.message : "The recorded day does not load." }); });
    return () => stop.abort();
  }, [name]);
  return got.name === name ? got : { day: null, error: null };
}

export interface DayPlayer {
  /** The tick on screen, and the recorded clock in seconds from the start of the day. */
  tick: number; sec: number;
  playing: boolean; mode: DayMode; ended: boolean;
  toggle: () => void;
  setMode: (m: DayMode) => void;
  /** Go to this many seconds from the start of the day. */
  seek: (sec: number) => void;
}

export function useDayPlayer(day: RecordedDay | null, visible = true): DayPlayer {
  const [playing, setPlaying] = useState(false);
  const [mode, setModeState] = useState<DayMode>(8);
  const [now, setNow] = useState(START);
  const at = useRef({ sec: 0, tick: -1, view: 0, pushed: 0 });
  const live = useRef({ playing, mode });
  live.current = { playing, mode };
  const end = day ? day.at[day.ticks - 1] : 0;

  /** Hand the yard the day at `sec`. `jump` names a new showing, so every car is placed and none is driven there. */
  const show = useCallback((sec: number, jump: boolean) => {
    if (!day) return;
    const a = at.current, tick = day.tickAt(sec);
    if (jump) a.view++;
    a.sec = sec; a.tick = tick; a.pushed = performance.now();
    const m = live.current.mode;
    useTwinStore.getState().setSnapshot(day.snapshot(tick, String(a.view), m === "lapse" ? 1 : m, sec));
    setNow({ day, tick, sec });
  }, [day]);

  // a day that has just loaded: its yard, its first tick
  useEffect(() => {
    const store = useTwinStore.getState();
    if (!day) { store.setActiveSimRunId(null); return; }
    store.setActiveSimRunId(day.file.run);
    store.setLayout(day.file.layout);
    store.setConnected(true);
    at.current = { sec: 0, tick: -1, view: at.current.view, pushed: 0 };
    show(0, true);
    setPlaying(true);
    return () => { useTwinStore.getState().setActiveSimRunId(null); };
  }, [day, show]);

  // the yard holds still when the clock does: it moves the cars and arms on its own clock otherwise
  useEffect(() => { useTwinStore.getState().setPaused(!playing); }, [playing, day]);

  useEffect(() => {
    if (!day || !playing || !visible) return;
    if (mode === "lapse") {
      const t = setInterval(() => {
        const next = Math.min(end, at.current.sec + LAPSE_SIM_S);
        show(day.at[day.tickAt(next)], true);
        if (next >= end) setPlaying(false);
      }, LAPSE_MS);
      return () => clearInterval(t);
    }
    // the yard's own clock ran on while it was held, so say the time again before it moves
    show(at.current.sec, false);
    let last = performance.now();
    const t = setInterval(() => {
      const wall = performance.now(), sec = Math.min(end, at.current.sec + ((wall - last) / 1000) * mode);
      last = wall;
      if (day.tickAt(sec) !== at.current.tick || wall - at.current.pushed >= PUSH_MS) show(sec, false);
      else { at.current.sec = sec; setNow((n) => ({ ...n, sec })); }
      if (sec >= end) setPlaying(false);
    }, CLOCK_MS);
    return () => clearInterval(t);
  }, [day, playing, mode, visible, show, end]);

  // the clock belongs to the day it was read from: another day starts at its own start, also in the picture before its first tick
  const here = now.day === day ? now : START;
  const ended = !!day && here.sec >= end;
  const seek = useCallback((sec: number) => show(Math.max(0, Math.min(end, sec)), true), [show, end]);
  const setMode = useCallback((m: DayMode) => {
    // out of the time lapse the cars stand where the last step put them, and drive on from there
    live.current.mode = m;
    setModeState(m);
  }, []);
  const toggle = useCallback(() => {
    if (!live.current.playing && at.current.sec >= end) show(0, true);
    setPlaying((p) => !p);
  }, [show, end]);

  return { tick: here.tick, sec: here.sec, playing, mode, ended, toggle, setMode, seek };
}
