// DayPage.test.tsx: the recorded-day page plays the lab's own file through the yard's own driver, asks the live twin for
// nothing, and says at every moment that it is a recording. The 3D scene is stubbed (jsdom has no WebGL); the day, the
// clock, the store, the bridge and the motion driver are the real ones.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { readDay, type DayFile } from "@/lib/recordedDay";
import { twinMotionDriver } from "@/engine/TwinMotionDriver";
import { useTwinStore } from "@/store/twinStore";
import { useVehicleStore } from "@/store/vehicleStore";
import type { SceneViewer } from "@/components/canvas/DepotScene3D";
import type { DayEntry } from "./days";
import { LAPSE_MS, LAPSE_SIM_S, useDayPlayer } from "./useDayPlayer";
import { BOARD_ORDER, GROUP } from "./dayWords";

const S: { scene: SceneViewer | null } = { scene: null };
vi.mock("@/components/canvas/DepotScene3D", () => ({
  default: ({ viewer }: { viewer: SceneViewer }) => { S.scene = viewer; return <div data-testid="scene" />; },
}));
const { live } = vi.hoisted(() => ({ live: vi.fn() }));
vi.mock("@/lib/ottoTwin", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/ottoTwin")>();
  // every read of the live twin, whatever its name
  return { ...real, twin: new Proxy(real.twin, { get: (_, name) => (...a: unknown[]) => { live(name, ...a); return new Promise(() => undefined); } }) };
});
// three hours of a 300-car lab day, 3 PM to 6 PM CT, as record_day.py packed it: the rush takes the ready cars out
const { days } = vi.hoisted(() => ({ days: [{ name: "lab-300", words: "Test day, 300 cars" }] as DayEntry[] }));
vi.mock("./days", async (importOriginal) => ({ ...(await importOriginal<typeof import("./days")>()), DAYS: days }));
const { default: DayPage } = await import("./DayPage");
const { DAYS: SITE_DAYS } = await vi.importActual<typeof import("./days")>("./days");

const FILE = JSON.parse(readFileSync("src/day/__fixtures__/recordedDay.lab300.json", "utf8")) as DayFile;
const DAY = readDay(FILE), PATH = `/days/${days[0].name}.json`;
let asked: string[];
/** This site, with the day's file on it. An unknown path answers with the app's own page, as the hosting does. */
function site(answer: (path: string) => Response = (p) =>
  p === PATH ? new Response(JSON.stringify(FILE), { headers: { "content-type": "application/json" } }) : new Response("<!doctype html>", { headers: { "content-type": "text/html" } })) {
  asked = [];
  vi.stubGlobal("fetch", vi.fn((u: string) => { asked.push(String(u)); return Promise.resolve(answer(String(u))); }));
}

beforeEach(() => {
  S.scene = null;
  site();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ({ getExtension: () => null }) as never);
  window.history.replaceState(null, "", "/day.html");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  live.mockClear();
  act(() => useTwinStore.getState().reset());
  twinMotionDriver.clear();
  window.history.replaceState(null, "", "/");
});

const open = async () => { render(<DayPage />); await screen.findByRole("slider"); };
const banner = () => screen.getByTestId("day-banner").textContent;
/** The board's number for a group. */
const board = (k: (typeof BOARD_ORDER)[number]) => Number(within(screen.getByRole("region", { name: GROUP[k].label })).getByText(/^\d+$/).textContent);
/** Presses the strip at an hour of the day. */
const seekTo = (hours: number) => {
  const bar = screen.getByRole("slider"), width = DAY.at[DAY.ticks - 1];
  vi.spyOn(bar, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width, height: 100 } as DOMRect);
  // jsdom has no PointerEvent, and its stand-in drops clientX: a mouse event by the pointer's name carries it
  fireEvent(bar, new MouseEvent("pointerdown", { bubbles: true, clientX: hours * 3600 }));
  fireEvent(bar, new MouseEvent("pointerup", { bubbles: true }));
};
/** Lets the page's own timers run for this long. The yard's motion is not under test there, so it stands still. */
const run = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const openStill = async () => {
  vi.spyOn(twinMotionDriver, "start").mockImplementation(() => undefined);
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await open();
  await run(50);
};

describe("the recorded-day page", () => {
  it("says that it is a recording before the day loads, while it plays, and when it cannot load", async () => {
    render(<DayPage />);
    expect(banner()).toContain("Recorded lab day. Simulated. Not live.");
    expect(screen.getByRole("status").textContent).toBe("The recorded day loads…");
    await screen.findByRole("slider");
    expect(banner()).toContain("Recorded lab day. Simulated. Not live.");
    expect(banner()).toContain(`run ${FILE.run.slice(0, 8)}`);
    expect(banner()).toContain(`seed ${FILE.seed}`);
    cleanup();
    site(() => new Response("<!doctype html>", { headers: { "content-type": "text/html" } }));
    render(<DayPage />);
    expect((await screen.findByRole("alert")).textContent).toBe("The recorded day is not on this site.");
    expect(banner()).toContain("Recorded lab day. Simulated. Not live.");
  });

  it("asks for the day's file and nothing else: the live twin is never read", async () => {
    await open();
    seekTo(2);
    fireEvent.click(screen.getByRole("button", { name: "Time lapse" }));
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(asked).toEqual([PATH]);
    expect(live).not.toHaveBeenCalled();
  });

  it("names a day it does not have, and asks for nothing", () => {
    window.history.replaceState(null, "", "/day.html?day=somebody-elses");
    render(<DayPage />);
    expect(screen.getByRole("alert").textContent).toBe("This page has no recorded day with that name.");
    expect(asked).toEqual([]);
    expect(live).not.toHaveBeenCalled();
  });

  it("offers the other recorded days when there are any, and plays the one that is picked", async () => {
    await open();
    expect(screen.queryByRole("group", { name: "Recorded days" })).toBeNull();
    cleanup();
    const other: DayFile = { ...FILE, name: "lab-other", seed: FILE.seed + 1 }, path = `/days/${other.name}.json`;
    days.push({ name: other.name, words: "Another test day, 300 cars" });
    try {
      site((p) => (p === PATH || p === path ? new Response(JSON.stringify(p === path ? other : FILE), { headers: { "content-type": "application/json" } }) : new Response("", { status: 404 })));
      await open();
      seekTo(2);
      const pick = within(screen.getByRole("group", { name: "Recorded days" }));
      expect(pick.getByRole("button", { name: "Test day, 300 cars" }).getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(pick.getByRole("button", { name: "Another test day, 300 cars" }));
      await waitFor(() => expect(banner()).toContain(`seed ${other.seed}`));
      expect(banner()).toContain("Another test day, 300 cars");
      expect(pick.getByRole("button", { name: "Another test day, 300 cars" }).getAttribute("aria-pressed")).toBe("true");
      expect(Number(screen.getByRole("slider").getAttribute("aria-valuenow"))).toBeLessThan(120);     // from its start
      expect(window.location.search).toBe("?day=lab-other");
      expect(asked).toEqual([PATH, path]);
      expect(live).not.toHaveBeenCalled();
    } finally { days.pop(); }
  });

  it("starts another day at its own start, from the first picture on", () => {
    const other = readDay({ ...FILE, name: "lab-other", seed: FILE.seed + 1 }), drawn: number[][] = [];
    const { result, rerender, unmount } = renderHook(({ day }) => {
      const p = useDayPlayer(day);
      if (day === other) drawn.push([p.tick, p.sec, Number(p.ended)]);
      return p;
    }, { initialProps: { day: DAY } });
    act(() => result.current.seek(DAY.at[DAY.ticks - 1]));
    expect(result.current.ended).toBe(true);
    rerender({ day: other });
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.filter(([, sec, ended]) => sec >= 120 || ended)).toEqual([]);     // no picture of it at the hour of the day before it
    unmount();
  });

  it("puts every car on the board, as the lab counted them, at any hour", async () => {
    await open();
    for (const h of [0, 1.2, 2.1, 2.9]) {
      seekTo(h);
      const k = DAY.tickAt(h * 3600);
      for (const g of BOARD_ORDER) expect(board(g), `${g} at hour ${h}`).toBe(DAY.count(k, g));
      expect(BOARD_ORDER.reduce((n, g) => n + board(g), 0)).toBe(FILE.fleet);
    }
  });

  it("draws every car at the depot, and no car that is out", async () => {
    await openStill();
    for (const h of [0, 1.5, 2.6]) {
      seekTo(h);
      await run(20);
      const k = DAY.tickAt(h * 3600);
      const here = FILE.cars.map((c) => c[0]).filter((_, i) => !["out", "home"].includes(DAY.groupAt(k, i))).sort();
      expect(here.length).toBe(DAY.onSite(k));
      expect(here.length).toBeGreaterThan(40);
      expect(useVehicleStore.getState().vehicles.map((v) => v.id).sort()).toEqual(here);
      expect(screen.getByTestId("yard-words").textContent).toMatch(new RegExp(`^${here.length} cars at the depot(?!\\.)`));
    }
  });

  it("says so when the yard cannot draw every car at the depot", async () => {
    await openStill();
    act(() => useVehicleStore.setState((s) => ({ vehicles: s.vehicles.slice(2) })));
    const k = useTwinStore.getState().snapshot!.run!.tick_count!;
    expect(screen.getByTestId("yard-words").textContent).toContain(`${DAY.onSite(k)} cars at the depot. The yard draws ${DAY.onSite(k) - 2} of them`);
  });

  it("plays at the twin's own speeds, holds still on pause, and steps the time lapse without driving a car", async () => {
    await openStill();
    const snap = () => useTwinStore.getState().snapshot!.run!, sim = () => Date.parse(snap().sim_clock!);
    expect(snap().speed_x).toBe(8);
    const first = snap().sim_run_id, from = sim();
    await run(9000);
    expect(snap().sim_run_id).toBe(first);                             // the same showing: the driver drives between ticks
    expect(sim() - from).toBeGreaterThan(8 * 7000);
    expect(sim() - from).toBeLessThan(8 * 12000);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(useTwinStore.getState().paused).toBe(true);
    const held = sim();
    await run(5000);
    expect(sim()).toBe(held);
    fireEvent.click(screen.getByRole("button", { name: "Time lapse" }));
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    await run(LAPSE_MS * 4 + 50);
    expect(snap().sim_run_id).not.toBe(first);                         // each step places the cars anew
    expect(sim() - held).toBeGreaterThanOrEqual(3 * (LAPSE_SIM_S - FILE.step_s) * 1000);
  });

  it("stops at the end of the day, and plays it again from the start", async () => {
    await openStill();
    fireEvent.keyDown(screen.getByRole("slider"), { key: "End" });
    await run(600);
    fireEvent.click(screen.getByRole("button", { name: "Play the day again" }));
    await run(300);
    expect(Number(screen.getByRole("slider").getAttribute("aria-valuenow"))).toBeLessThan(120);
    expect(useTwinStore.getState().paused).toBe(false);
  });

  it("still shows the day in a browser that cannot draw 3D", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => null);
    await open();
    expect(screen.getByRole("alert").textContent).toMatch(/cannot draw the 3D depot/);
    expect(board("out")).toBe(DAY.count(0, "out"));
  });
});

describe("the recorded days on this site", () => {
  it("each one is whole: every car is counted at every tick, and its score is with it", () => {
    for (const { name, words } of SITE_DAYS) {
      const text = readFileSync(`public/days/${name}.json`, "utf8");
      expect(text.length, "bytes").toBeLessThan(9_000_000);
      const f = JSON.parse(text) as DayFile, d = readDay(f);
      expect(f.name).toBe(name);
      expect(words).toContain(`${f.fleet} cars`);
      expect(d.at[d.ticks - 1] / 3600).toBeGreaterThan(23.8);
      for (let k = 0; k < d.ticks; k++) expect(BOARD_ORDER.reduce((n, g) => n + d.count(k, g), 0)).toBe(f.fleet);
      for (const w of [f.score.charge_wait, f.score.wash_wait, f.score.bay_wait]) expect(w.n).toBeGreaterThan(0);
      // rule 9: a day in which a car left with work open is not a day to show
      expect(f.score.left_with_work_open).toBe(0);
      expect(f.score.left_short).toBe(0);
    }
  });

  it("says so when it has none yet, and asks for nothing", () => {
    const all = days.splice(0);
    try {
      render(<DayPage />);
      expect(screen.getByRole("alert").textContent).toBe("This site has no recorded day yet.");
      expect(banner()).toContain("Recorded lab day. Simulated. Not live.");
      expect(asked).toEqual([]);
    } finally { days.push(...all); }
  });
});
