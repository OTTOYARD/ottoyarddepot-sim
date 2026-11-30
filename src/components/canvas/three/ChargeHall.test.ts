// The halls' cutaway (ChargeHall.hallSeeThrough): see-through for every camera but a far, level one.
import { describe, expect, it } from 'vitest';
import { hallSeeThrough, HALL_SOLID_BEYOND_U } from './ChargeHall';

const deg = (d: number) => (d * Math.PI) / 180;

describe("the charging halls' cutaway", () => {
  it('is see-through beside a hall, at eye level', () => {
    expect(hallSeeThrough(20, deg(2), false)).toBe(true);
  });
  it('is see-through from above, however far', () => {
    expect(hallSeeThrough(400, deg(45), false)).toBe(true);
  });
  it('is solid only from far off and level', () => {
    expect(hallSeeThrough(HALL_SOLID_BEYOND_U + 40, deg(5), false)).toBe(false);
  });
  it('does not flicker at the edge: once on, it stays on a little past the limit', () => {
    expect(hallSeeThrough(HALL_SOLID_BEYOND_U * 1.05, deg(5), true)).toBe(true);
    expect(hallSeeThrough(HALL_SOLID_BEYOND_U * 1.05, deg(5), false)).toBe(false);
  });
});
