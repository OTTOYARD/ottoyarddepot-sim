// ============================================================================
// THE ARRIVAL INSPECTION ARCH (sitePlan.ARRIVAL_ARCH), against the recorded motion.
//
// The arch photographs every arriving car as it drives through, so two things must hold
// on the cars the cockpit actually draws: no moving car comes near its legs or its pedestal,
// and the cars that pass through it pass straight, inside its clear width.
// ============================================================================
import { describe, expect, it } from "vitest";
import { replayFlow } from "./__fixtures__/flowReplay";
import { arrivalArchSolids, boxGap, boxOf } from "@/lib/structurePlan";
import { ARRIVAL_ARCH } from "@/lib/sitePlan";
import { CAR_LENGTH, CAR_WIDTH } from "@/engine/motion/traffic";

const M = 0.4785;
const solids = arrivalArchSolids().map((k) => ({ kind: k.kind, box: boxOf(k.r) }));

describe("the arrival inspection arch on the recorded runs", () => {
  for (const fixture of ["fresh0922", "busyday"] as const) {
    it(`${fixture}: every moving car keeps 0.5 m from its legs and its pedestal, and the cars through it drive straight`, () => {
      let least = Infinity, leastPedestal = Infinity, samples = 0, worstTurn = 0;
      const through = new Set<string>();
      const lastY = new Map<string, number>();
      replayFlow(fixture, {
        maxWallMs: fixture === "fresh0922" ? 420_000 : undefined,
        onStep: (poses) => {
          for (const p of poses) {
            if (!p.moving || Math.abs(p.x - ARRIVAL_ARCH.cx) > 20 || Math.abs(p.y - ARRIVAL_ARCH.cy) > 12) continue;
            samples++;
            const body = { cx: p.x, cy: p.y, hl: CAR_LENGTH / 2, hw: CAR_WIDTH / 2, th: p.heading };
            for (const k of solids) {
              const g = boxGap(body, k.box);
              least = Math.min(least, g);
              if (k.kind === 'arrival-arch-pedestal') leastPedestal = Math.min(leastPedestal, g);
            }
            // a car whose centre crosses the arch's line between its legs passes through it
            const prev = lastY.get(p.id);
            if (prev !== undefined && (prev - ARRIVAL_ARCH.cy) * (p.y - ARRIVAL_ARCH.cy) <= 0
              && Math.abs(p.x - ARRIVAL_ARCH.cx) < ARRIVAL_ARCH.clear / 2) {
              through.add(p.id);
              worstTurn = Math.max(worstTurn, Math.abs(((p.heading * 180) / Math.PI + 360) % 360 - 270));
            }
            lastY.set(p.id, p.y);
          }
        },
      });
      console.log(`ARCH ${fixture}: ${samples} car-samples near it, ${through.size} cars through it, least gap to a leg or the pedestal ${(least * M).toFixed(2)} m (to the pedestal ${(leastPedestal * M).toFixed(2)} m), heading through it within ${worstTurn.toFixed(1)} deg of north`);
      expect(samples).toBeGreaterThan(1000);
      expect(through.size).toBeGreaterThan(5);
      expect(least * M).toBeGreaterThanOrEqual(0.5);
      expect(leastPedestal).toBeLessThan(Infinity);
      expect(worstTurn).toBeLessThanOrEqual(5);
    }, 180_000);
  }
});
