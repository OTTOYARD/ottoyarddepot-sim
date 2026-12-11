// The tire session: the service bay's machine plays its program inside the twin's seat, only for a tire job, for the
// car's own model, and finishes on the car it started on (otto-q-core 0842, 0843).
import { describe, expect, it } from 'vitest';
import { LIFT } from './tireSpec';
import { tireJobFor, TIRE_VEHICLES } from './tireProgram';
import { cellAngles, cellCycle, cellHome, lerpCell } from './tireCellProgram';
import {
  FINISH_S, IDLE_TIRE, RATE_FILL_MIN, RATE_MAX, RATE_MIN, WORK_END_MARGIN_S, advanceTireSession, carRise, carWheelsOf, secureTarget, tireCycleFor,
  tireLetsCarMove, tireSecuring, tireStepOf, tireWheelsOf, unsecureSpans, type TireInput, type TireSession,
} from './tireSession';
import { wallJobOf } from './wheelWall';

const seat = (over: Partial<TireInput> = {}): TireInput => ({
  dt: 0.5, vehicleId: 'car-1', active: true, job: 'replacement', model: 'tesla_model_y', endsInS: 720, sinceS: 0, ...over,
});

/** Run a session through `seconds` of sim time with the seat's clocks moving as the twin's would. */
function play(s: TireSession, seconds: number, base: TireInput, dt = 0.5): { s: TireSession; maxRise: number; steps: Set<string> } {
  let maxRise = 0;
  const steps = new Set<string>();
  for (let t = 0; t < seconds - 1e-9; t += dt) {
    s = advanceTireSession(s, {
      ...base, dt,
      endsInS: base.endsInS != null ? base.endsInS - t - dt : null,
      sinceS: base.sinceS != null ? base.sinceS + t + dt : null,
    });
    maxRise = Math.max(maxRise, carRise(s));
    const st = tireStepOf(s);
    if (st) steps.add(st.id);
  }
  return { s, maxRise, steps };
}

describe('OTTO-TIRE: the session in the yard', () => {
  it('reads the job from the seat\'s work: a replacement before a rotation, nothing for other work', () => {
    expect(tireJobFor(['tire_replacement'])).toBe('replacement');
    expect(tireJobFor(['tire_rotation'])).toBe('rotation');
    expect(tireJobFor(['mechanical_pm', 'tire_rotation'])).toBe('rotation');
    expect(tireJobFor(['tire_replacement', 'tire_rotation'])).toBe('replacement');
    expect(tireJobFor(['fault_repair'])).toBeNull();
    expect(tireJobFor(null)).toBeNull();
  });

  it('stays home for a seat that is not a tire job, or is not on', () => {
    expect(advanceTireSession(IDLE_TIRE, seat({ job: null })).phase).toBe('home');
    expect(advanceTireSession(IDLE_TIRE, seat({ active: false })).phase).toBe('home');
    expect(advanceTireSession(IDLE_TIRE, seat({ vehicleId: null })).phase).toBe('home');
  });

  it('plays the whole replacement inside a 12-minute seat and ends 20 s before it, with the car lifted 0.50 m', () => {
    const c = tireCycleFor('tesla_model_y', 'replacement');
    const start = advanceTireSession(IDLE_TIRE, seat());
    expect(start.phase).toBe('working');
    expect(start.rate).toBeCloseTo(c.total / (720 - WORK_END_MARGIN_S), 9);
    const mid = play(start, 720 - WORK_END_MARGIN_S - 30, seat());
    expect(mid.s.phase).toBe('working');
    expect(mid.maxRise).toBeCloseTo(LIFT.serviceRise, 6);
    const end = play(mid.s, 40, seat({ endsInS: 50, sinceS: 670 }));
    expect(end.s.phase).toBe('home');
    expect(end.s.completedFor).toBe('car-1');
    expect(carRise(end.s)).toBe(0);
    expect(tireLetsCarMove(end.s)).toBe(true);
  });

  it('plays the rotation for a rotation seat: the front wheels wait on the wall while the rear ones move forward', () => {
    const r = play(advanceTireSession(IDLE_TIRE, seat({ job: 'rotation' })), 710, seat({ job: 'rotation' }));
    for (const id of ['f_turn_wall', 'rf_mount', 'w_take_grip', 'w_mount']) expect(r.steps.has(id), id).toBe(true);
    expect(r.steps.has('f_new_take_grip')).toBe(false);
    expect(r.s.phase).toBe('home');
  });

  it('plays each model\'s own program', () => {
    for (const v of TIRE_VEHICLES) {
      const s = advanceTireSession(IDLE_TIRE, seat({ model: v.key }));
      expect(tireCycleFor(s.model, 'replacement').vehicle.key).toBe(v.key);
    }
    // a car with no model the yard knows plays the Model Y's
    expect(tireCycleFor('no_such_model', 'rotation').vehicle.key).toBe('tesla_model_y');
  });

  it('joins a seat already under way where the program would be', () => {
    const c = tireCycleFor('tesla_model_y', 'replacement');
    const s = advanceTireSession(IDLE_TIRE, seat({ sinceS: 300, endsInS: 420 }));
    expect(s.rate).toBeCloseTo(c.total / (300 + 420 - WORK_END_MARGIN_S), 9);
    expect(s.t).toBeCloseTo(300 * s.rate, 9);
  });

  it('works through a long seat that carries a technician\'s work too, instead of finishing in its first half', () => {
    // Chase, 2026-12-11: "sat in the bay for a long time with little to no movement". A 39.5-minute seat (run 52dfc2d3)
    const c = tireCycleFor('tesla_model_y', 'replacement');
    const s = advanceTireSession(IDLE_TIRE, seat({ endsInS: 2371 }));
    expect(s.rate).toBeCloseTo(c.total / (2371 - WORK_END_MARGIN_S), 9);
    expect(s.rate).toBeLessThan(RATE_MIN);
    const end = play(s, 2371 - WORK_END_MARGIN_S - 30, seat({ endsInS: 2371 }));
    expect(end.s.phase).toBe('working'); // still at work 30 s before its program ends
    // never slower than RATE_FILL_MIN: on a very long seat the program ends early, at that pace
    expect(advanceTireSession(IDLE_TIRE, seat({ endsInS: 4000 })).rate).toBe(RATE_FILL_MIN);
  });

  it('on a seat that renews the brakes, does its job first and parks its arms for the technician (Chase, 2026-12-06)', () => {
    const s = advanceTireSession(IDLE_TIRE, seat({ endsInS: 2371, brakes: true }));
    expect(s.rate).toBe(RATE_MIN);
    const c = tireCycleFor('tesla_model_y', 'replacement');
    expect(play(s, c.total / RATE_MIN + 5, seat({ endsInS: 2371, brakes: true })).s.phase).toBe('home');
  });

  it('runs no faster than RATE_MAX times nominal when the seat is short', () => {
    const s = advanceTireSession(IDLE_TIRE, seat({ endsInS: 60 }));
    expect(s.rate).toBe(RATE_MAX);
  });

  it('finishes from wherever it is when the seat ends early, and lowers the car on the way home', () => {
    // 100 s in: the car is on the lift and no nut is loose yet
    const mid = play(advanceTireSession(IDLE_TIRE, seat()), 100, seat());
    expect(carRise(mid.s)).toBeGreaterThan(0);
    expect(secureTarget(tireCycleFor('tesla_model_y', 'replacement'), mid.s.t)).toBeNull();
    const f = advanceTireSession(mid.s, seat({ active: false }));
    expect(f.phase).toBe('finishing');
    expect(tireSecuring(f)).toBe(false);
    expect(tireLetsCarMove(f)).toBe(false);
    const done = play(f, FINISH_S + 1, seat({ active: false }));
    expect(done.s.phase).toBe('home');
    expect(carRise(done.s)).toBe(0);
  });

  it('knows where a car is not secure: from the first nut loosened to the last nut torqued, each end a whole car', () => {
    for (const v of TIRE_VEHICLES) for (const job of ['replacement', 'rotation'] as const) {
      const c = tireCycleFor(v.key, job);
      const sp = unsecureSpans(c);
      expect(sp.length, `${v.key} ${job}`).toBe(job === 'replacement' ? 2 : 1);
      const bookAt = (t: number) => { let acc = 0; for (const st of c.steps) { if (t < acc + st.seconds) return st.wheels; acc += st.seconds; } return c.steps[c.steps.length - 1].wheels; };
      for (const [a, b] of sp) {
        expect(a).toBeGreaterThan(0); expect(b).toBeLessThan(c.total); expect(b).toBeGreaterThan(a);
        // just outside each end every hub carries a wheel and no head holds one
        for (const t of [a - 0.01, b + 0.01]) {
          const w = bookAt(t);
          expect(w.head, `${v.key} ${job} ${t}`).toBeNull();
          expect(w.hub[0]).not.toBeNull(); expect(w.hub[1]).not.toBeNull();
        }
        // and inside, a target is always one of the ends
        for (let t = a + 0.5; t < b; t += 3) expect([a, b]).toContain(secureTarget(c, t));
      }
      // outside every span the car is secure
      expect(secureTarget(c, 1)).toBeNull();
      expect(secureTarget(c, c.total - 1)).toBeNull();
    }
  });

  it('puts a wheel back before it goes home when the seat ends just after the wheel came off', () => {
    const c = tireCycleFor('tesla_model_y', 'replacement');
    const [a, b] = unsecureSpans(c)[0];
    const t0 = a + (b - a) * 0.25;   // the front wheel is off, nearer the span's start
    const mid: TireSession = { ...advanceTireSession(IDLE_TIRE, seat()), t: t0 };
    expect(carWheelsOf(mid).bare[0]).toBe(true);
    let s = advanceTireSession(mid, seat({ active: false }));
    expect(s.phase).toBe('finishing');
    expect(tireSecuring(s)).toBe(true);
    expect(s.secureTo).toBe(a);
    let secs = 0, last = s.t;
    while (tireSecuring(s) && secs < 200) {
      expect(tireLetsCarMove(s)).toBe(false);
      expect(tireWheelsOf(s)).not.toBeNull();          // the wheels are still the job's to draw
      expect(wallJobOf(s)?.state).toBe('working');
      s = advanceTireSession(s, seat({ active: false, dt: 0.5 })); secs += 0.5;
      expect(s.t).toBeLessThanOrEqual(last); last = s.t;   // the program plays back
    }
    expect(secs).toBeLessThanOrEqual((t0 - a) / RATE_MAX + 1);
    expect(s.t).toBe(a);
    expect(carWheelsOf({ ...s, secureTo: a }).bare).toEqual([false, false]);   // both hubs carry a wheel at the target
    expect(tireWheelsOf(s)).toBeNull();
    const done = play(s, FINISH_S + 1, seat({ active: false }));
    expect(done.s.phase).toBe('home');
    expect(done.s.completedFor).toBe('car-1');
    expect(done.s.completedJob ?? null).toBeNull();     // the old wheels are back on: no job was done
    expect(carRise(done.s)).toBe(0);
  });

  it('fits the last wheel before it goes home when the seat ends near the end of the job, and the job counts as done', () => {
    const c = tireCycleFor('tesla_model_y', 'replacement');
    const [a, b] = unsecureSpans(c)[1];
    const t0 = a + (b - a) * 0.8;    // the rear wheel is off, nearer the span's end
    let s = advanceTireSession({ ...advanceTireSession(IDLE_TIRE, seat()), t: t0 }, seat({ active: false }));
    expect(s.secureTo).toBe(b);
    for (let i = 0; i < 400 && s.phase !== 'home'; i++) s = advanceTireSession(s, seat({ active: false, dt: 0.5 }));
    expect(s.phase).toBe('home');
    expect(s.completedJob).toBe('replacement');
    expect(wallJobOf(s)).toEqual({ vehicleId: 'car-1', job: 'replacement', state: 'done' });
  });

  it('secures a rotation too, and a car that changes mid-job is treated the same way', () => {
    const c = tireCycleFor('tesla_model_y', 'rotation');
    const [a, b] = unsecureSpans(c)[0];
    const mid: TireSession = { ...advanceTireSession(IDLE_TIRE, seat({ job: 'rotation' })), t: (a + b) / 2 + 5 };
    let s = advanceTireSession(mid, seat({ job: 'rotation', vehicleId: 'car-2' }));
    expect(tireSecuring(s)).toBe(true);
    expect(s.secureTo).toBe(b);
    for (let i = 0; i < 600 && s.phase !== 'home'; i++) s = advanceTireSession(s, seat({ job: 'rotation', vehicleId: 'car-2', dt: 0.5 }));
    expect(s.phase).toBe('home');
    expect(s.completedFor).toBe('car-1');
    expect(s.completedJob).toBe('rotation');
  });

  it('finishes on the car it started on, and does not start again for that car while its seat lasts', () => {
    const mid = play(advanceTireSession(IDLE_TIRE, seat()), 100, seat());
    expect(advanceTireSession(mid.s, seat({ vehicleId: 'car-2' })).phase).toBe('finishing');
    const done = play(advanceTireSession(IDLE_TIRE, seat({ endsInS: 300 })), 400, seat({ endsInS: 300 }));
    expect(done.s.completedFor).toBe('car-1');
    expect(advanceTireSession(done.s, seat({ endsInS: 5, sinceS: 395 })).phase).toBe('home');
    // the next car's seat plays
    expect(advanceTireSession(advanceTireSession(done.s, seat({ vehicleId: null })), seat({ vehicleId: 'car-2' })).phase)
      .toBe('working');
  });

  it('can finish from any step of any model\'s program: every pose on the way home is in the arms\' reach', () => {
    const home = cellHome();
    let poses = 0;
    for (const v of TIRE_VEHICLES) for (const job of ['rotation', 'replacement'] as const) {
      const c = cellCycle(v, job);
      for (let i = 0; i < c.steps.length; i++) for (const u of [0, 0.5]) {
        const from = c.stateAt(i, u);
        for (const f of [0.2, 0.4, 0.6, 0.8]) {
          expect(() => cellAngles(lerpCell(from, home, f)), `${v.key} ${job} ${c.steps[i].id} ${f}`).not.toThrow();
          poses++;
        }
      }
    }
    expect(poses).toBeGreaterThan(5000);
  });
});
