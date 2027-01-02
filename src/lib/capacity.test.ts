// capacity.test.ts: the Capacity tab's reader and words. The lab's table is read from whatever JSON carried it, never
// throws, and never turns a missing number into a 0. The fixture's numbers are made up.
import { describe, expect, it } from 'vitest';
import {
  CAPACITY_SLUG, availability, capacityFromFeed, carsText, curvePoints, fleetOf, headDays, headLevel, hourRows, levelKey, longestOfAll, longestWait, numText, otherRules, percentText, readCapacity, strictYear, usualLevels, weakestDay, weekSizes, wholePercent,
} from '@/lib/capacity';
import type { ResearchFeed } from '@/lib/ottoTwin';
import fixture from '@/components/tabs/__fixtures__/capacity.twoKinds.json';
import weekFixture from '@/components/tabs/__fixtures__/capacity.week.json';
import allYear from '@/components/tabs/__fixtures__/capacity.allYear.json';

const cap = readCapacity(fixture)!, [mild, cold] = cap.days;

describe('wholePercent', () => {
  it('rounds down, so that no share is 100% when some days missed, and none looks as if it met a mark that it missed', () => {
    expect([100, 99.96, 99.6, 99.4, 94.9, 85.6, 0].map(wholePercent)).toEqual(['100%', '99%', '99%', '99%', '94%', '85%', '0%']);
    expect(wholePercent(100 * (57 / 100))).toBe('57%');      // 56.99999999999999 to a computer
  });
});

describe('readCapacity', () => {
  it('reads the site, the standard, the days and the many cars at once', () => {
    expect(cap.site).toEqual({ posts: 30, wash_bays: 3, service_bays: 2 });
    expect([cap.standard_min, cap.pass_pct]).toEqual([30, 95]);
    expect(cap.days.map((d) => [d.kind, d.largest, d.first_that_fails, d.few])).toEqual([['mild weekday', 410, 510, 310], ['January Saturday', null, 210, null]]);
    expect([mild.bay, cold.bay]).toEqual([{ n: 38, within: 92.1, max: 64, planned: 12 }, null]);
    expect(usualLevels(mild).map((l) => l.fleet)).toEqual([310, 410, 410, 510]);
    expect(cap.surge.map((s) => s.cars)).toEqual([31, 62]);
    expect(usualLevels(mild).map((l) => [l.mwh_a_day, l.peak_kw])[0]).toEqual([20.5, 2440]);
    expect(cap.assumes).toHaveLength(2);
  });

  it('reads the long calculation of the service bays, smallest fleet first, and keeps a size at which they cannot keep up', () => {
    expect([cap.bays?.days, cap.bays?.largest]).toEqual([1500, 450]);
    expect(cap.bays?.saturday).toBeNull();          // an older table has no Saturday of its own
    expect(readCapacity({ ...fixture, bays: { ...fixture.bays, saturday: { largest: 405, sizes: [] } } })?.bays?.saturday).toBe(405);
    expect(cap.bays?.sizes.map((s) => [s.fleet, s.late, s.jobs])).toEqual([[310, 0.6, 7.1], [410, 3.1, 9.4], [510, 7.9, 11.8], [610, 100, null]]);
    for (const bays of [undefined, null, 3, {}, { days: 1500 }, { days: 1500, sizes: [] }, { days: 1500, sizes: [{ fleet: 310 }] }, { sizes: fixture.bays.sizes }])
      expect(readCapacity({ ...fixture, bays })?.bays).toBeNull();
  });

  it('answers null for anything that holds no day to draw, and never throws', () => {
    const day = { kind: 'mild weekday', levels: [{ fleet: 'many', run: 'x', pass: true }] };
    for (const v of [null, undefined, 3, 'x', [], {}, { days: [] }, { read_at: 'x', days: [] }, { read_at: 'x', days: [day] }, { days: mild }]) expect(readCapacity(v)).toBeNull();
  });

  it('keeps a missing number missing', () => {
    const c = readCapacity({ read_at: '2026-12-30T03:00:00Z', days: [{ kind: 'mild weekday', levels: [{ fleet: 150, run: 'r', pass: true }] }] })!;
    const d = c.days[0], l = d.levels[0];
    expect([d.few, d.bay, d.largest, d.air_c, l.charge, l.visits, l.rider_hours_met, l.mwh_a_day, l.peak_kw, c.site, c.bays]).toEqual(Array(11).fill(null));
    expect(l.hours).toEqual({});
    expect([availability(l), longestWait(l)]).toEqual([null, null]);
    expect(hourRows(l)).toEqual([]);
    expect(curvePoints(d)).toEqual([{ fleet: 150, pass: true, avg: null, p95: null, max: null }]);
  });
});

describe('a table with one fleet for the whole week', () => {
  const week = readCapacity(weekFixture)!, [m, july, jan] = week.days;
  it('keeps a season that the full twin has not played, with the fast model\'s answer', () => {
    expect(week.days.map((d) => [d.kind, d.largest, d.fast, fleetOf(d), d.levels.length])).toEqual([['mild week', 410, 410, 410, 3], ['July week', null, 360, 360, 0], ['January week', null, null, null, 0]]);
    expect(readCapacity({ ...weekFixture, days: [{ kind: 'July week', levels: [] }] })).toBeNull();
  });
  it('names each day of a run of several days apart, and stands on the one with the longest waits', () => {
    expect(new Set(m.levels.map(levelKey)).size).toBe(3);
    expect(headLevel(m)).toMatchObject({ day: 'Saturday', run: m.levels[1].run });
  });
  it('reads the days of the week of each size, and finds the one that fails first', () => {
    expect(m.chance[2].week.map((w) => [w.day, w.days_pass])).toEqual([['Monday', 48], ['Tuesday', 48], ['Wednesday', 48], ['Thursday', 48], ['Friday', 48], ['Saturday', 47], ['Sunday', 48]]);
    expect(weakestDay(m.chance[3])).toMatchObject({ day: 'Saturday', days: 48, days_pass: 41 });
    expect([weakestDay(m.chance[0]), weakestDay(undefined)]).toEqual([null, null]);
    expect(weekSizes(m).map((c) => c.fleet)).toEqual([385, 410, 435, 460]);
    expect([weekSizes(july), weekSizes(jan), weekSizes(mild)].map((r) => r.map((c) => c.fleet))).toEqual([[360, 385], [110, 160], []]);
  });
  it('reads the reasons for the visits, and the battery of the cars that came only to charge', () => {
    expect(m.levels[0].why.low_soc_reserve).toEqual({ visits: 50, battery_at_call: 9.8 });
    expect(m.levels[0].to_charge).toEqual({ n: 350, median: 16.4, most: 24.9, over_20: 21 });
    expect([mild.levels[0].why, mild.levels[0].to_charge]).toEqual([{}, null]);
  });
  it('reads how near the limit the size for the week is, and says nothing when no day was missed or the size was not played', () => {
    const all_weeks = { weeks: 432, day: 'saturday', rows: [{ fleet: 435, held_pct: 86.8 }, { fleet: 410, held_pct: 94.9 }, { fleet: 385, held_pct: 97.7 }] };
    const edge = (more: object) => readCapacity({ ...weekFixture, all_weeks: { ...all_weeks, ...more } })?.edge;
    expect(edge({})).toEqual({ weeks: 432, day: 'Saturday', one_in: 20, under: { fleet: 385, one_in: 43 }, over: { fleet: 435, one_in: 8 }, week: [] });
    // 5 of 432 missed is 1 in 86. The rounded percent, 98.8, would say 1 in 83
    expect(edge({ rows: [{ fleet: 410, held: 410, held_pct: 94.9 }, { fleet: 385, held: 427, held_pct: 98.8 }] })).toMatchObject({ one_in: 20, under: { fleet: 385, one_in: 86 } });
    expect(edge({ rows: [{ fleet: 410, held: 432, held_pct: 100 }] })).toBeNull();
    const by_day = { monday: 432, tuesday: 432, wednesday: 432, thursday: 432, friday: 430, saturday: 410, sunday: 431 };
    expect(edge({ rows: [{ fleet: 410, held_pct: 94.9, by_day }] })?.week.map((r) => [r.fleet, r.days.map((d) => `${d.days_pass} of ${d.days}`)[5]])).toEqual([[410, '410 of 432']]);
    expect(edge({ rows: [{ fleet: 410, held_pct: 94.9, by_day: { monday: 432 } }] })?.week).toEqual([]);
    expect(edge({ rows: [{ fleet: 410, held_pct: 94.9 }, { fleet: 385, held_pct: 100 }] })).toMatchObject({ under: null, over: null });
    for (const none of [{ rows: [] }, { rows: [{ fleet: 410, held_pct: 100 }] }, { rows: [{ fleet: 385, held_pct: 97.7 }] }, { rows: [{ fleet: 410 }] }, { day: 7 }, { weeks: null }]) expect(edge(none)).toBeNull();
    expect([week.edge, cap.edge]).toEqual([null, null]);
  });
  it('reads what a return percentage costs, lowest battery first, and says nothing without the rule of the table or with nothing beside it', () => {
    const at = (largest: number | null, visits: number | null = null) => ({ largest, visits }), kinds = (a: number | null, b: number | null, v = 1) => ({ 'mild week': at(a, v), 'January week': at(b) });
    const rows = [{ latest: 20, earliest: 25, also: '', seasons: kinds(300, 90) }, { latest: 15, earliest: 20, also: 'works on', seasons: kinds(435, 110) },
      { latest: 15, earliest: 20, also: '', rule: true, seasons: kinds(410, 110, 1.05) }, { latest: 40, earliest: 45, also: '', seasons: kinds(210, null) }];
    const read = (r: unknown) => readCapacity({ ...weekFixture, returns: { rows: r } })?.returns;
    expect(read(rows)?.kinds).toEqual(['mild week', 'January week']);
    expect(read(rows)?.rows.map((r) => [r.latest, r.earliest, r.works_on, r.rule, ...r.largest])).toEqual([
      [15, 20, false, true, 410, 110], [15, 20, true, false, 435, 110], [20, 25, false, false, 300, 90], [40, 45, false, false, 210, null]]);
    expect(read(rows)?.rows[0].visits).toBe(1.05);
    // a window with no size at all is left out, and a season that a row does not have stays empty
    expect(read([rows[2], { latest: 50, earliest: 55, seasons: kinds(null, null) }, { latest: 10, earliest: 20, seasons: { 'mild week': at(435, 1) } }])?.rows.map((r) => r.largest)).toEqual([[435, null], [410, 110]]);
    for (const none of [undefined, null, 'x', [], [rows[2]], [rows[0], rows[1]], [{ latest: 15 }, { rule: true }]]) expect(read(none)).toBeNull();
    expect([week.returns, cap.returns]).toEqual([null, null]);
  });
  it('reads the size with the drive back to the riders counted, and only when it is smaller', () => {
    const back = (rows: unknown) => readCapacity({ ...weekFixture, easy: { rows } })?.way_back, row = (largest: unknown) => [{ what: 'as it is', largest: 410 }, { what: 'a car drives to the riders first, 11 to 12 minutes after each visit', largest }];
    expect([back(row(385)), back(row(410)), back(row(null)), back([]), back('none'), week.way_back]).toEqual([385, null, null, null, null, null]);
  });
  it('reads the worst hour for many cars at once, for the fleet of the week only', () => {
    const any_hour = { tried: [5, 10], rows: [{ hour: 0 }, { hour: 3 }, { hour: 0 }], least: [{ fleet: 410, day: 'saturday', within_30: 10 }, { fleet: 310, day: 'saturday', within_30: 15 }] };
    const worst = (more: object) => readCapacity({ ...weekFixture, any_hour: { ...any_hour, ...more } })?.worst_hour;
    expect(worst({})).toEqual({ hours: 2, least: 5, days: [{ day: 'Saturday', cars: 10 }] });
    for (const none of [{ tried: [] }, { rows: [] }, { least: [] }, { least: [{ fleet: 310, day: 'saturday', within_30: 15 }] }]) expect(worst(none)).toBeNull();
    expect([week.worst_hour, week.riders_pct, week.drive_home]).toEqual([null, null, null]);
  });
  it('reads one size for the whole year, and drops what it cannot count', () => {
    const y = readCapacity({ ...weekFixture, all_year: allYear.all_year })!.all_year!;
    expect([y.size, y.mark, y.freezing, y.plan]).toEqual([260, 7, 17, { under_c: 5, early_pct: 40, charge_pct: 80, days: 48.3, evening: true, agreed: false }]);
    expect(y.sizes.map((s) => [s.fleet, s.now, s.plan, s.plus5, s.plus10])).toEqual([[210, 6.2, 0.4, null, null], [260, 12.3, 2.9, null, null], [310, 26.1, 8.8, 4.2, 2.2]]);
    expect(y.sure).toEqual({ sets: 32, rows: [{ fleet: 260, middle: 6.5, one_in_ten: 18.5, most: 36, now: { middle: 19, one_in_ten: 33 } }, { fleet: 310, middle: 21, one_in_ten: 44, most: 80, now: null }] });
    expect([y.personal?.fleet, y.personal?.rows.map((r) => [r.cars, r.away]), y.parking, y.twin?.plan.within, y.twin?.now.longest]).toEqual([260, [[25, 140], [50, 165]], { places: 131, away: 124, one_in_20: 138 }, 99.6, 205]);
    expect(readCapacity(weekFixture)!.all_year).toBeNull();
    expect(readCapacity({ ...weekFixture, all_year: { ...allYear.all_year, rows: [] } })!.all_year).toBeNull();
    expect(readCapacity({ ...weekFixture, all_year: { ...allYear.all_year, twin: { ...allYear.all_year.twin, with_plan: null }, sure: 'x' } })!.all_year).toMatchObject({ twin: null, sure: null });
  });

  it('reads what the average of a year hides: January, and the weakest day of the week', () => {
    const y = readCapacity({ ...weekFixture, all_year: allYear.all_year })!.all_year!;
    expect([y.sizes[1].january, y.sizes[1].weakest]).toEqual([{ now: { pct: 79.4, missed: 6.4 }, plan: { pct: 93.6, missed: 2 } }, { now: { day: 'Saturday', pct: 93.1 }, plan: { day: 'Saturday', pct: 98.2 } }]);
    // each day of the week by itself at least so many times in 100: a harder test than all days together
    expect([strictYear(y, 95, 'now'), strictYear(y, 95, 'plan'), strictYear(y, 80, 'now'), strictYear(y, 99.5, 'now')]).toEqual([210, 260, 310, null]);
    const bare = { ...allYear.all_year, plan: { ...allYear.all_year.plan, from_the_evening_before: undefined }, rows: allYear.all_year.rows.map(({ fleet, as_it_is }) => ({ fleet, as_it_is: { missed: as_it_is.missed, weekdays_pct: { monday: 99 } } })) };
    const old = readCapacity({ ...weekFixture, all_year: bare })!.all_year!;      // a table that does not split the year
    expect([old.plan.evening, old.sizes[0].january, old.sizes[0].weakest, strictYear(old, 95, 'now')]).toEqual([false, { now: null, plan: null }, { now: null, plan: null }, null]);
  });
  it('reads the most without the planner, the same weeks with other fleets, and the fleets of other kinds of car', () => {
    const rows = ['planner', 'simple', 'never early'].map((way, i) => ({ way, days_pass: { friday: 330 - i, saturday: 320 - 50 * i } }));
    const planning = { ...weekFixture.planning, steps: [{ ...weekFixture.planning.steps[0], way: 'never early' }, weekFixture.planning.steps[1]], by_day: { fleet: 410, weeks: 336, rows, other_fleets: [{ fleet: 385, weeks: 144, rows }, { fleet: 360, weeks: 144 }] } };
    const c = readCapacity({ ...weekFixture, planning, kinds_of_car: { rows: [{ what: 'each car is one model', largest: 185 }, { what: 'each car is one other model', least: 310, largest: 535 }, { what: 'never held', largest: null }] } })!;
    expect([c.planning!.never, c.planning!.others]).toEqual([110, [{ fleet: 385, weeks: 144, name: 'Saturday', planner: 320, simple: 270, never: 220 }]]);
    expect(c.kinds_of_car).toEqual([{ what: 'each car is one model', least: null, largest: 185 }, { what: 'each car is one other model', least: 310, largest: 535 }]);
    expect([week.planning!.never, week.planning!.others, week.kinds_of_car]).toEqual([null, [], []]);
  });
  it('reads that the larger fleets miss by only a little on one exact number', () => {
    const at = { 'mild week': { largest: 235, visits: 1.1 } }, near = { kind: 'mild week', day: 'saturday', least: 260, most: 385, from_100: 91, to_100: 94 };
    const read = (just_misses: unknown) => readCapacity({ ...weekFixture, returns: { rows: [{ latest: 15, earliest: 20, rule: true, seasons: at }, { latest: 20, earliest: 20, seasons: at, just_misses }] } })!.returns!.rows.map((r) => r.near);
    expect(read(near)).toEqual([null, { least: 260, most: 385, day: 'Saturday', from: 91, to: 94 }]);
    for (const none of [undefined, null, {}, { ...near, day: 3 }, { ...near, to_100: null }]) expect(read(none)).toEqual([null, null]);
  });

  it('reads three years, their months, and the range when every input is off', () => {
    expect([week.year?.years, week.year?.sizes[2].within, week.year?.sizes[2].months.length]).toEqual([3, 91.6, 12]);
    expect([cap.year?.years, cap.year?.sizes[2].months]).toEqual([1, []]);
    expect(week.range).toMatchObject({ sets: 32, low: 310, middle: 360, high: 435 });
    expect(week.range?.held).toHaveLength(10);
    expect([week.plan_with, week.promise, week.margin?.fleet, week.margin?.also_if.length]).toEqual([{ fleet: 360, cases: 19, of: 32 }, { fleet: 310, cases: 29, of: 32 }, 385, 2]);
    expect([cap.plan_with, cap.promise, cap.margin]).toEqual([null, null, null]);
    expect(week.range?.inputs.map((x) => x.moves)).toEqual([-0.62, -0.55, -0.21]);      // the strongest first
    expect(cap.range).toBeNull();
  });
});

describe('capacityFromFeed', () => {
  const feed = (metrics: Record<string, unknown>, slug = CAPACITY_SLUG): ResearchFeed => ({
    depot_id: 'd', read_at: '2026-12-30T03:00:00Z',
    findings: [{ slug, phase: 'P4', item: 'P4.1', kind: 'measurement', status: 'measured', title: 't', summary: 's', metrics,
      evidence: null, run_ids: [], measured_at: null, updated_at: '2026-12-30T03:00:00Z' }],
  });
  it('finds the table in the capacity finding, and only there', () => {
    expect(capacityFromFeed(feed({ capacity: fixture }))?.days).toHaveLength(2);
    expect(capacityFromFeed(feed({ capacity: fixture }, 'p2-capacity'))).toBeNull();
    expect(capacityFromFeed(feed({}))).toBeNull();
    expect(capacityFromFeed(null)).toBeNull();
  });
});

describe('what the tab works out', () => {
  it('stands on the largest fleet that meets the standard, or the smallest tested when none does', () => {
    expect(headLevel(mild)?.fleet).toBe(410);
    expect(headLevel(cold)?.fleet).toBe(210);
  });
  it('draws one point for each fleet size, the worse of two seeds, and no other rules', () => {
    expect(curvePoints(mild)).toEqual([
      { fleet: 310, pass: true, avg: 0.4, p95: 2, max: 11 }, { fleet: 410, pass: true, avg: 2.2, p95: 10, max: 27 }, { fleet: 510, pass: false, avg: 14.2, p95: 48, max: 71 },
    ]);
  });
  it('takes the verdict of a size from the lab, which judges all its days together', () => {
    const one = mild.levels.map((l) => (l.fleet === 410 && l.run === usualLevels(mild)[1].run ? { ...l, pass: false } : l));
    expect(curvePoints({ ...mild, levels: one }).map((p) => p.pass)).toEqual([true, true, false]);
    expect(curvePoints({ ...mild, levels: one, sizes: [] }).map((p) => p.pass)).toEqual([true, false, false]);
  });
  it('gives each other rule its largest fleet that meets the standard, or the size that does not', () => {
    expect(otherRules(mild)).toEqual([{ arm: 'charged to 90%', largest: 510, failed: null, days: 1 }, { arm: 'battery only', largest: null, failed: 310, days: 1 }]);
    expect(otherRules(cold)).toEqual([]);
  });
  it('takes the visits and the average wait over every day like the one that stands for the kind, each charge counted once', () => {
    expect(headDays(mild)).toEqual({ days: 2, day: '', visits: 451, wait: 2 });
    const more = { ...mild, levels: mild.levels.map((l) => (l.run === headLevel(mild)!.run ? { ...l, visits: 300, charge: { ...l.charge!, n: 1353 } } : l)) };
    expect(headDays(more)).toMatchObject({ visits: 376, wait: 2.1 });      // 1.8 min for 451 charges and 2.2 min for 1,353
    expect(headDays({ ...mild, levels: [] })).toBeNull();
  });
  it('counts a car that is out or ready as one that can take a rider, and leaves out what rounds to 0', () => {
    const l = headLevel(mild)!;
    expect(availability(l)).toBe(93);
    expect(hourRows(l).map((r) => r.kind)).toEqual(['out', 'ready', 'charging', 'home', 'work', 'waiting']);
    expect(longestWait(l)).toBe(27);      // of two days with this fleet, the one with the longer waits
  });
  it('takes the longest wait over every day of the full twin with that fleet, and not only over the day that stands for it', () => {
    const more = (max: number) => ({ ...mild, levels: mild.levels.map((x) => (x.fleet === 410 && x.run !== headLevel(mild)!.run && !x.arm ? { ...x, wash: { ...x.wash!, max } } : x)) });
    expect(longestOfAll(mild)).toEqual({ days: 2, fleet: 410, min: 27 });
    expect(longestWait(headLevel(more(52))!)).toBe(27);
    expect(longestOfAll(more(52))).toEqual({ days: 2, fleet: 410, min: 52 });
    expect(longestOfAll({ ...mild, levels: [] })).toBeNull();
  });
});

describe('words', () => {
  it('writes a dash for nothing, and thousands with a comma', () => {
    expect([numText(null, ' min'), numText(1008), numText(2.04, ' min'), carsText(null), carsText(1), carsText(1200)]).toEqual(['—', '1,008', '2 min', '—', '1 car', '1,200 cars']);
  });
  it('writes a date of the table in words, and leaves a number that is no date', () => {
    const t = { ...weekFixture, assumes: ['The software called them until 2027-01-01, at 40 to 45%.', 'Run 2027-13-01 is no date.'], planning: { ...weekFixture.planning, steps: [{ ...weekFixture.planning.steps[0], what: 'the rule until 2026-12-30: near 10%' }] } };
    const c = readCapacity(t)!;
    expect([c.assumes[0], c.assumes[1], c.planning!.steps[0].what]).toEqual(['The software called them until January 1, 2027, at 40 to 45%.', 'Run 2027-13-01 is no date.', 'the rule until December 30, 2026: near 10%']);
  });
  it('does not call a day with a miss 100%', () => {
    expect([percentText(100), percentText(99.97), percentText(99.6), percentText(null)]).toEqual(['100%', 'over 99.9%', '99.6%', '—']);
  });
});
