#!/usr/bin/env node
// ============================================================================
// liveWheelWallShots — film the service bays' wheel walls from a LIVE run, and print what the
// page reads of them (twinMotionDriver.wheelWallAt: the snapshot's `wheel_walls`, otto-q-core 0864).
// Read-only: the view only reads the run.
//
//   npx vite --host 127.0.0.1 --port 8093                       # in another shell (dev build)
//   node scripts/liveWheelWallShots.mjs <sim_run_id> <out dir> [tag] [wait seconds]
//
//   tag "job": wait up to <wait seconds> for a tire replacement, and shoot it while it plays,
//   late in the program, and after the engine records the worn set in the floor tier.
//   any other tag: shoot both bays now, as <tag>-*.jpg.
// ============================================================================
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const RUN = process.argv[2], OUT = process.argv[3], TAG = process.argv[4] ?? "a", WAIT = Number(process.argv[5] ?? 0);
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: "/opt/pw-browsers/chromium",
  proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1,localhost" } : undefined,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, ignoreHTTPSErrors: false });
const page = await ctx.newPage(); const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 300)));
await page.goto(`http://127.0.0.1:8093/view.html?run=${RUN}&cam=se&spin=0`, { waitUntil: "domcontentloaded", timeout: 120000 });
await page.waitForFunction(() => !!window.__depotCam && !!window.__twinDriver, null, { timeout: 240000 });
const read = () => page.evaluate(() => {
  const d = window.__twinDriver;
  const out = {};
  for (const bay of ["SVC-01", "SVC-02", "SERVICE-01", "SERVICE-02", "SVC-1", "SVC-2"]) {
    const w = d.wheelWallAt(bay); const s = d.tireSessionAt(bay);
    if (w !== null || s) out[bay] = { wall: w === undefined ? "not said" : w, session: s ? { phase: s.phase, vehicleId: s.vehicleId, job: s.job, plan: s.plan ?? null, completedFor: s.completedFor, completedJob: s.completedJob ?? null, t: s.t } : null };
  }
  return { out, keys: d.wheelWalls ? [...d.wheelWalls.keys()] : null };
});
let r = null; const t0 = Date.now();
while (Date.now() - t0 < 120000) { r = await read(); if (r.keys) break; await page.waitForTimeout(1500); }
const shoot = async (tag, cams) => { for (const [k, [p, t]] of Object.entries(cams)) {
  await page.evaluate(([p, t]) => window.__depotCam?.(p, t), [p, t]); await page.waitForTimeout(7000);
  await page.screenshot({ path: join(OUT, `${tag}-${k}.jpg`), type: "jpeg", quality: 86 }); } };
if (TAG === "job") {
  const cams = { "bay1-inside": [[33.5, 6, 82], [29, 2, 66]], "bay2-inside": [[8, 6, 56.5], [13, 2, 70]] };
  const log = []; let stage = 0; const t1 = Date.now();
  while (Date.now() - t1 < WAIT * 1000 && stage < 3) {
    const x = await read();
    const hit = Object.entries(x.out).find(([, b]) => b.session?.job === "replacement" || b.session?.completedJob === "replacement" || (b.wall?.wornSets?.length ?? 0) > 0);
    if (hit) {
      const [bay, b] = hit;
      if (stage === 0 && b.session?.phase === "working" && b.session.t > 150) { log.push({ stage: "working", bay, b }); await shoot("job1-working", cams); stage = 1; }
      else if (stage === 1 && b.session?.phase === "working" && b.session.t > 420) { log.push({ stage: "late", bay, b }); await shoot("job2-late", cams); stage = 2; }
      else if (stage >= 1 && (b.wall?.wornSets?.length ?? 0) > 0) { log.push({ stage: "fitted", bay, b }); await shoot("job3-fitted", cams); stage = 3; }
    }
    await page.waitForTimeout(1500);
  }
  writeFileSync(join(OUT, "job-read.json"), JSON.stringify({ log, errors }, null, 1));
  console.log(JSON.stringify({ log, errors })); await browser.close(); process.exit(0);
}
if (WAIT) await page.waitForTimeout(WAIT * 1000);
r = await read();
const shots = { "bay1-inside": [[33.5, 6, 82], [29, 2, 66]], "bays-above": [[21, 40, 96], [21, 0, 69]], "bay2-inside": [[8, 6, 56.5], [13, 2, 70]] };
for (const [k, [p, t]] of Object.entries(shots)) {
  await page.evaluate(([p, t]) => window.__depotCam?.(p, t), [p, t]);
  await page.waitForTimeout(9000);
  await page.screenshot({ path: join(OUT, `${TAG}-${k}.jpg`), type: "jpeg", quality: 86 });
}
const after = await read();
writeFileSync(join(OUT, `${TAG}-read.json`), JSON.stringify({ before: r, after, errors }, null, 1));
console.log(JSON.stringify({ before: r, after, errors }));
await browser.close();
