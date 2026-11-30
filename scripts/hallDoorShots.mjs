#!/usr/bin/env node
// ============================================================================
// hallDoorShots: the charging halls' stall doors WORKING, on a recorded run, READ-ONLY.
//
// The twin says whether the doors work or stand open (otto-q-core 0850, the snapshot's
// `hall_doors`). A recorded run carries no such key, so its doors stand open. This plays a
// recorded run in the live view (view.html) with `hall_doors.mode` set to `working` in each
// served frame (scripts/lib/fixturePlayback.mjs, `mutateSnapshot`), and shoots canopy A's
// west wall from the lane and all three halls from above, several times. Every write is
// refused in the browser. Nothing touches the database.
//
//   PORT=8093 npx vite --host 127.0.0.1 --port 8093
//   node scripts/hallDoorShots.mjs --url http://127.0.0.1:8093/ --out docs/pr-shots/charge-hall
//
//   --url U   --out DIR   --fixture NAME (fresh0922)   --mode working|held_open   --frames N (4)
// ============================================================================
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { installFixtureRoutes, loadFixture } from "./lib/fixturePlayback.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return dflt;
  const v = process.argv[i + 1];
  return v === undefined || v.startsWith("--") ? true : v;
};
const URL_ = String(arg("url", "http://127.0.0.1:8080/")).replace(/\/?$/, "/");
const OUT = resolve(arg("out", "hall-door-shots"));
const MODE = String(arg("mode", "working"));
const FRAMES = Number(arg("frames", 4));
const CHROMIUM = arg("chromium", existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined);
mkdirSync(OUT, { recursive: true });

const F = loadFixture(ROOT, String(arg("fixture", "fresh0922")));
const browser = await chromium.launch({
  ...(CHROMIUM ? { executablePath: CHROMIUM } : {}),
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 300)));
const routes = await installFixtureRoutes(page, F, {
  relay: true,
  mutateSnapshot: (snap) => ({ ...snap, hall_doors: { mode: MODE, reason: "shots", temp_c: null, precip: null, work_below_c: 10 } }),
});
await page.goto(URL_ + "view.html", { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => !!window.__depotCam, null, { timeout: 180000 });
await page.waitForTimeout(12000);

// plan -> world: x = 150 - x, z = 110 - y
const CAMS = {
  wall: [[92, 7, -4], [64, 2.5, -14]],        // canopy A's west wall, from over the lane west of it
  above: [[0, 64, -86], [0, 0, -14]],         // all three halls from the south
};
const shots = [];
for (let i = 0; i < FRAMES; i++) {
  for (const [k, [p, t]] of Object.entries(CAMS)) {
    await page.evaluate(([p, t]) => window.__depotCam?.(p, t), [p, t]);
    await page.waitForTimeout(6000);
    const file = `doors-${MODE}-${k}-${i}.jpg`;
    await page.screenshot({ path: join(OUT, file), type: "jpeg", quality: 84, timeout: 180000 });
    shots.push(file);
  }
}
const summary = { url: URL_, mode: MODE, shots, refused: [...routes.refusedRequests], pageErrors: errors };
writeFileSync(join(OUT, `doors-${MODE}.json`), JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));
await browser.close();
process.exit(errors.length ? 1 : 0);
