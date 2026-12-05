/**
 * FILM A TIRE JOB IN THE YARD ON A LIVE RUN.
 *
 * Opens the yard on a run, waits until a service bay's machine is working, points the camera into that bay and takes a
 * picture every few seconds until the job is done, then once more. Beside each picture it writes what the page read at
 * that moment: the session (job, program seconds, the wall cells its plan uses) and the wall's stock as OTTO-Q says it.
 *
 *   npx vite --host 127.0.0.1 --port 8093
 *   node scripts/liveTireJobFilm.mjs <run id> <out dir> [seconds between pictures, default 15] [minutes to wait, default 60]
 *                                    [a vehicle id to follow while waiting]
 *
 * Software GL draws about 1 frame a second: slow the run's playback while the job plays.
 */
import { chromium } from "@playwright/test";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const RUN = process.argv[2], OUT = process.argv[3];
const EVERY = Number(process.argv[4] ?? 15) * 1000, WAIT_MIN = Number(process.argv[5] ?? 60);
/** optional: a car to follow while waiting; its place in the yard is written every 10 seconds, to show why no job began */
const FOLLOW = process.argv[6] ?? null;
/** heartbeats (10 s each) a seated car may take to reach its bay in the yard before the page is opened again */
const REOPEN_BEATS = Number(process.argv[7] ?? 9);
mkdirSync(OUT, { recursive: true });
const LOG = join(OUT, "film.jsonl");
// 2 views of each bay, taken in turn, both from inside and raised to see over the car: from behind it and from ahead
const CAMS = {
  "SVC-01": [[[34.5, 10, 83], [29, 1.5, 66]], [[23.5, 10, 51], [29, 1.5, 68]]],
  "SVC-02": [[[7, 10, 55.5], [13, 1.5, 70]], [[18.5, 10, 85], [13, 1.5, 68]]],
};

const browser = await chromium.launch({
  executablePath: "/opt/pw-browsers/chromium",
  proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1,localhost" } : undefined,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
// A small page while it waits: software GL then draws more frames a second, and the yard's cars keep nearer the sim
// clock (the yard moves a car at most 0.1 s a frame). The page is made large when a job begins.
const SMALL = { width: 360, height: 225 }, LARGE = { width: 1440, height: 900 };
const ctx = await browser.newContext({ viewport: SMALL, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on("pageerror", (e) => appendFileSync(LOG, JSON.stringify({ pageerror: String(e).slice(0, 300) }) + "\n"));
await page.goto(`http://127.0.0.1:8093/view.html?run=${RUN}&cam=se&spin=0`, { waitUntil: "domcontentloaded", timeout: 120000 });
await page.waitForFunction(() => !!window.__depotCam && !!window.__twinDriver, null, { timeout: 240000 });
// frames drawn, to write the page's frame rate beside each heartbeat
const countFrames = () => page.evaluate(() => { window.__frames = 0; const f = () => { window.__frames++; requestAnimationFrame(f); }; requestAnimationFrame(f); });
await countFrames();
let framesAt = Date.now();
const fps = async () => { const n = await page.evaluate(() => { const k = window.__frames; window.__frames = 0; return k; }); const now = Date.now(), v = n / ((now - framesAt) / 1000); framesAt = now; return Math.round(v * 10) / 10; };

const read = () => page.evaluate(() => {
  const d = window.__twinDriver, out = {};
  for (const bay of ["SVC-01", "SVC-02"]) {
    const s = d.tireSessionAt(bay), w = d.wheelWallAt(bay);
    out[bay] = {
      wall: w === undefined ? "not said" : w,
      session: s ? { phase: s.phase, vehicleId: s.vehicleId, job: s.job, model: s.model, t: Math.round(s.t * 10) / 10,
        rate: s.rate, plan: s.plan ?? null, completedFor: s.completedFor, completedJob: s.completedJob ?? null } : null,
    };
  }
  return out;
});
const note = (o) => { const line = JSON.stringify({ at: new Date().toISOString(), ...o }); appendFileSync(LOG, line + "\n"); console.log(line); };

// the followed car as the yard has it: its stall, lane and status, whether it stands on its stall's pose, its seat
const follow = () => page.evaluate((veh) => {
  const d = window.__twinDriver, e = d.entries?.get(veh);
  return {
    car: e ? { stallId: e.stallId, lane: e.lane, vstatus: e.vstatus, onPose: !!d.onStallPose?.(e),
      parked: !!d.physicallyParked?.(e), at: [e.car?.x, e.car?.y, e.car?.heading].map((n) => Math.round(n * 100) / 100),
      stall: (() => { const p = d.stallPos?.get(e.stallId); return p ? [p.x, p.y, e.stallHeading].map((n) => Math.round(n * 100) / 100) : null; })() } : null,
    seat: d.baySeatFor(veh), tire: d.tireBayFor(veh),
  };
}, FOLLOW);

// wait for a machine at work
let bay = null, r = null, beat = 0, stuck = 0;
const t0 = Date.now();
while (Date.now() - t0 < WAIT_MIN * 60000) {
  r = await read();
  bay = Object.keys(r).find((b) => r[b].session?.phase === "working") ?? null;
  if (bay) break;
  if (FOLLOW && beat++ % 5 === 0) {
    const f = await follow();
    note({ fps: await fps(), waiting: f, sessions: Object.fromEntries(Object.entries(r).map(([b, v]) => [b, v.session?.phase ?? null])) });
    // The yard moves its cars at most 0.1 s a frame. At 1 frame a second a car drives far slower than the sim clock and
    // does not reach its bay while its seat lasts. A page opened now puts the car where OTTO-Q has it: open it again.
    if (f.seat && !(f.car?.lane === "service" && f.car.onPose) && ++stuck >= REOPEN_BEATS) {
      note({ reopen: "the car is seated and has not reached the bay's place in the yard" });
      stuck = 0;
      await page.reload({ waitUntil: "domcontentloaded", timeout: 120000 });
      await page.waitForFunction(() => !!window.__depotCam && !!window.__twinDriver, null, { timeout: 240000 });
      await countFrames();
    }
  }
  await page.waitForTimeout(2000);
}
if (!bay) { note({ result: "no job began", read: r }); await browser.close(); process.exit(2); }
note({ began: bay, read: r[bay] });
await page.setViewportSize(LARGE);

let n = 0, afterDone = 0;
while (n < 400) {
  await page.evaluate(([p, t]) => window.__depotCam?.(p, t), CAMS[bay][n % 2]);
  await page.waitForTimeout(3500);
  r = await read();
  const file = `${bay}-${String(n).padStart(3, "0")}-${n % 2 ? "b" : "a"}.jpg`;
  try { await page.screenshot({ path: join(OUT, file), type: "jpeg", quality: 82, timeout: 60000 }); }
  catch (e) { note({ file, shot: "failed", why: String(e).slice(0, 120) }); }
  note({ file, read: r[bay] });
  n++;
  if (r[bay].session?.phase !== "working") { if (++afterDone >= 3) break; }
  await page.waitForTimeout(EVERY);
}
note({ result: "done", pictures: n });
await browser.close();
