import { describe, expect, it } from 'vitest';
import { calcLighting, lightShape, nightLevel } from './dayNight';

describe('the daylight under the tone curve (lightShape)', () => {
  it('trims the day, shapes its shadow fill, and leaves the night as it was', () => {
    const day = lightShape(0);
    expect(day.level).toBeCloseTo(0.7, 12);
    expect(day.ambient).toBeCloseTo(0.5, 12);
    expect(day.hemi).toBeCloseTo(0.85, 12);
    expect(day.env).toBeCloseTo(0.7, 12);
    expect(lightShape(1)).toEqual({ level: 1, ambient: 1, hemi: 1, env: 1 });
    // out of range is held to the ends
    expect(lightShape(-1)).toEqual(lightShape(0));
    expect(lightShape(2)).toEqual(lightShape(1));
  });

  it('moves one way from day to night, so dusk never flickers brighter', () => {
    let prev = lightShape(0);
    for (let k = 1; k <= 50; k++) {
      const s = lightShape(k / 50);
      for (const key of ['level', 'ambient', 'hemi', 'env'] as const) expect(s[key]).toBeGreaterThanOrEqual(prev[key]);
      prev = s;
    }
  });

  it('does not move the clock: noon is still day and 03:00 still night (the city lights follow this)', () => {
    expect(nightLevel(12 * 3600)).toBe(0);
    expect(nightLevel(3 * 3600)).toBe(1);
    expect(calcLighting(12 * 3600).sunI).toBe(4.5);
  });
});
