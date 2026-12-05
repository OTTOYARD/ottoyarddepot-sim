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
mkdirSync(OUT, { recursive: true });
const LOG = join(OUT, "film.jsonl");
const CAMS = { "SVC-01": [[33.5, 6, 82], [29, 2, 66]], "SVC-02": [[8, 6, 56.5], [13, 2, 70]] };

const browser = await chromium.launch({
  executablePath: "/opt/pw-browsers/chromium",
  proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1,localhost" } : undefined,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on("pageerror", (e) => appendFileSync(LOG, JSON.stringify({ pageerror: String(e).slice(0, 300) }) + "\n"));
await page.goto(`http://127.0.0.1:8093/view.html?run=${RUN}&cam=se&spin=0`, { waitUntil: "domcontentloaded", timeout: 120000 });
await page.waitForFunction(() => !!window.__depotCam && !!window.__twinDriver, null, { timeout: 240000 });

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
    car: e ? { stallId: e.stallId, lane: e.lane, vstatus: e.vstatus, onPose: !!d.onStallPose?.(e) } : null,
    seat: d.baySeatFor(veh), tire: d.tireBayFor(veh),
  };
}, FOLLOW);

// wait for a machine at work
let bay = null, r = null, beat = 0;
const t0 = Date.now();
while (Date.now() - t0 < WAIT_MIN * 60000) {
  r = await read();
  bay = Object.keys(r).find((b) => r[b].session?.phase === "working") ?? null;
  if (bay) break;
  if (FOLLOW && beat++ % 5 === 0) note({ waiting: await follow(), sessions: Object.fromEntries(Object.entries(r).map(([b, v]) => [b, v.session?.phase ?? null])) });
  await page.waitForTimeout(2000);
}
if (!bay) { note({ result: "no job began", read: r }); await browser.close(); process.exit(2); }
note({ began: bay, read: r[bay] });
await page.evaluate(([p, t]) => window.__depotCam?.(p, t), CAMS[bay]);
await page.waitForTimeout(4000);

let n = 0, afterDone = 0;
while (n < 400) {
  r = await read();
  const file = `${bay}-${String(n).padStart(3, "0")}.jpg`;
  try { await page.screenshot({ path: join(OUT, file), type: "jpeg", quality: 82, timeout: 60000 }); }
  catch (e) { note({ file, shot: "failed", why: String(e).slice(0, 120) }); }
  note({ file, read: r[bay] });
  n++;
  if (r[bay].session?.phase !== "working") { if (++afterDone >= 3) break; }
  await page.waitForTimeout(EVERY);
}
note({ result: "done", pictures: n });
await browser.close();
