// The 110m hurdles (events/hurdleRules.js, athletes/hurdler.js): the original's rules. Run: node --test test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { Hurdler } from '../src/athletes/hurdler.js';
import { ButtonSet, HurdleRun, HurdleAI, hurdlePositions, stepHurdles } from '../src/events/hurdleRules.js';

const S = CONFIG.loop.fixedStep;
const H = CONFIG.hurdles110;
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a}, wanted ${b}`);
const hurdler = () => new Hurdler({ ...CONFIG.runner, ...H.runner }, { ...CONFIG.dip, torsoLead: 0 }, 0);

/** A race: the first tap `first` ticks (1/32 s) after each set shows, then every `gap`; wrong(set, tap), and count(set) taps. */
function race({ first, gap, wrong = () => false, count = () => 3 }) {
  const r = hurdler();
  const set = new ButtonSet(r, H);
  const run = new HurdleRun(hurdlePositions(H.hurdles), H.clear);
  r.go(0);
  set.start(0);
  let next = (first - 1) / 32;
  let n = 0;
  let k = 0;
  const log = []; // each takeoff and bar: { at, x, before, after }
  for (let i = 0; i * S < 40; i++) {
    const t = i * S;
    while (next != null && next < t + S && !set.done) {
      set.press(wrong(k, n) ? set.slots.findIndex((c, j) => set.state[j] === 'live' && c !== set.next) : set.slots.indexOf(set.next), next);
      n++;
      next = n < count(k) ? next + gap / 32 : null;
    }
    r.update(S, t);
    const before = r.v;
    const hop = stepHurdles(run, r, set, t + S);
    if (hop) log.push({ ...hop, x: r.x, before, after: r.paceSpeed(), slots: set.slots });
    if (hop?.at === 'takeoff') {
      next = null;
      k++;
    } else if (hop) {
      n = 0;
      next = t + S + (first - 1) / 32;
    }
    const time = r.crossing(H.distance, t, S);
    if (time != null) return { time, run, set, log, r };
  }
  return { time: null, run, set, log, r };
}

test('race times match a tick-by-tick model of the original', () => {
  for (const [o, time, trips] of [
    [{ first: 14, gap: 6 }, 12.217, 0],
    [{ first: 11, gap: 5 }, 11.831, 0],
    [{ first: 25, gap: 11 }, 14.781, 0],
    [{ first: 14, gap: 6, wrong: (s, i) => s === 2 && i === 1 }, 12.415, 1],
    [{ first: 14, gap: 6, wrong: (s, i) => (s === 1 || s === 4) && i < 2 }, 13.697, 2],
    [{ first: 14, gap: 6, wrong: (s, i) => i === 0 }, 15.12, 7],
  ]) {
    const res = race(o);
    near(res.time, time, 0.06, JSON.stringify(o));
    assert.equal(res.run.trips, trips);
  }
});

test('seven hurdles; each set goes at takeoff and the next shows over the hurdle', () => {
  const { log, set } = race({ first: 14, gap: 6 });
  assert.deepEqual(log.map((e) => e.at), [...Array(6).fill(['takeoff', 'bar']).flat(), 'takeoff']);
  assert.equal(set.sets, 7); // GO and six hurdles
  hurdlePositions(H.hurdles).forEach((x, i) => {
    near(log[2 * i].x, x - H.clear.takeoff, 0.11, 'takeoff');
    assert.equal(log[2 * i].slots, null, 'nothing to tap in the air');
    if (i < 6) near(log[2 * i + 1].x, x, 0.11, 'over it');
  });
});

test('mistakes trip you: each wrong tap is one, an unfinished set is one', () => {
  const trips = (o) => race({ first: 14, gap: 6, ...o }).log.filter((e) => e.at === 'takeoff').map((e) => e.mistakes);
  assert.deepEqual(trips({}), [0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(trips({ wrong: (s, i) => s === 1 && i < 2 }), [0, 2, 0, 0, 0, 0, 0]);
  assert.deepEqual(trips({ count: (s) => (s === 3 ? 1 : 3) }), [0, 0, 0, 1, 0, 0, 0]);
  assert.deepEqual(trips({ wrong: (s, i) => s === 3 && i === 0, count: (s) => (s === 3 ? 2 : 3) }), [0, 0, 0, 1, 0, 0, 0]);
});

test('a mistake costs about 0.36 m/s at the hurdle, and nothing before it', () => {
  const r = hurdler();
  r.go(0);
  for (let k = 0; k < 12; k++) r.stride(0.2 + k * 0.2);
  const v = r.paceSpeed();
  r.wrong(r.clock);
  near(r.paceSpeed(), v, 1e-9, 'the wrong tap itself');
  r.clearHurdle(H.clear.missGap, r.clock);
  near(v - r.paceSpeed(), H.clear.missGap * H.runner.gain, 1e-9, 'at the hurdle');
});

test('with a set done your speed holds, however long the run to the hurdle', () => {
  const r = hurdler();
  r.go(0);
  [0.3, 0.5, 0.7].forEach((t) => r.stride(t));
  r.update(S, 0.7);
  const v = r.v;
  r.cruise();
  for (let t = 0.7; t < 3; t += S) r.update(S, t);
  assert.equal(r.v, v);
});

test('a whole set pressed inside one step still gets you off the line', () => {
  const r = hurdler();
  const set = new ButtonSet(r, H);
  r.go(0);
  set.start(0);
  for (let i = 0; i < 3; i++) set.press(set.slots.indexOf(set.next), 0.3);
  r.update(S, 0.3);
  assert.ok(r.v > CONFIG.runner.baseSpeed);
});

test('every rival finishes, at every level', () => {
  for (const level of ['highschool', 'collegiate', 'pro']) {
    for (let i = 0; i < 40; i++) {
      const r = hurdler();
      const ai = new HurdleAI(r, { ...CONFIG.ai[level], ...H.ai[level] });
      const run = new HurdleRun(hurdlePositions(H.hurdles), H.clear);
      ai.go(0);
      let t = 0;
      while (r.x < H.distance && t < H.maxRaceTime) {
        if (H.distance - r.x <= CONFIG.dip.promptDistance) r.carry();
        ai.update(t, S, r.x / H.distance, H.distance - r.x);
        r.update(S, t);
        stepHurdles(run, r, ai, t + S);
        t += S;
      }
      assert.ok(t > 11 && t < 18, `${level} ${t}`);
    }
  }
});
