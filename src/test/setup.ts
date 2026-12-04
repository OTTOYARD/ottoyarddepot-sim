import "@testing-library/jest-dom";
import { setInterval as nodeSetInterval } from "node:timers";

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});

// LET THE WORKER BREATHE BETWEEN TESTS, AND SAY WHEN A TEST DID NOT LET IT.
//
// What fails: vitest 3 arms a 60 s timer on every message a worker sends the main process (birpc's default; vitest
// 4.0.0 removed it for workers, but needs vite 6). The runner sends "onTaskUpdate" from the worker as a test starts,
// synchronously, when its last report is over 100 ms old. If the test then holds the thread for 60 s (a long
// synchronous computation), the timer has run out by the time the event loop turns again, and Node runs timers before
// it reads the reply that has been waiting in the pipe: the run reports "Timeout calling onTaskUpdate" and exits 1
// with every test passed. Over twelve Verify runs (404-430) the error appeared in exactly the six whose longest
// unbroken test ran 61 s or more (cadDetail.test.ts, tire_bay's contact measurement, 61 to 83 s) and in none of the
// six where it ran 60.1 s or less.
//
// So no test, hook or import may hold the thread for 60 s. One turn of the event loop after each test (below) keeps
// short tests from adding up; a single long computation must yield inside itself (cadContact.ts's contactGroupsAsync,
// cleanInterlock.test.ts's breathe). The real timers are taken here, before any test installs fake ones.
const realSetImmediate = globalThis.setImmediate;
const realSetTimeout = globalThis.setTimeout;

// The longest the thread was held, per test file: a 50 ms heartbeat on the real timer, and the longest gap between two
// beats. A file that held it for LOOP_BLOCK_WARN_S says so in the log, with the test it was in or just before, so the
// next slow computation is seen at 20 s on a fast day and not as a failed run at 60 s on a slow one.
const LOOP_BLOCK_WARN_S = 20;
const realNow = performance.now.bind(performance);
let lastBeat = realNow();
let gapS = 0;
const beat = () => { const now = realNow(); gapS = Math.max(gapS, (now - lastBeat) / 1000); lastBeat = now; };
nodeSetInterval(beat, 50).unref();
let worstBlockS = 0;
let worstBlockAt = "";
const readLoopBlock = (at: string) => {
  beat();
  if (gapS > worstBlockS) { worstBlockS = gapS; worstBlockAt = at; }
  gapS = 0;
};

afterEach(async () => {
  await new Promise<void>((resolve) => { realSetImmediate(resolve); });
  readLoopBlock(expect.getState().currentTestName ?? "");
});

afterAll(async () => {
  await new Promise<void>((resolve) => { realSetTimeout(resolve, 25); });
  readLoopBlock("the file's last hooks");
  if (worstBlockS >= LOOP_BLOCK_WARN_S) {
    console.warn(
      `[event-loop] ${expect.getState().testPath ?? "?"} held its worker's thread for ${worstBlockS.toFixed(1)} s without a break ` +
      `(in or just before: ${worstBlockAt || "its imports and first hooks"}). At 60 s vitest 3 fails the run: src/test/setup.ts.`,
    );
  }
});
